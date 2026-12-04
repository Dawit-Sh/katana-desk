//! The whole library for a paired phone: Katana lists every book on this PC (not only the ones being read),
//! shows their covers, and reads them from here without copying the file first. An EPUB is read through
//! ranges of `/api/v1/books/{id}/content` (the chapter in view and a few ahead), a comic or DjVu book a page
//! at a time (`/katana-sync/v1/books/{id}/pages/{n}`), and a phone that wants a book for offline still
//! downloads the whole file. Changes reach a phone that asks `/katana-sync/v1/changes` as they happen.
//!
//! The list goes out in pages of books ordered by id, and later only what changed since the phone's last
//! look: each book carries `catalog_at`, stamped by the database itself whenever anything a phone shows
//! changes (the triggers below), and books taken out of the library leave their id in `catalog_gone`.

use super::api::book_type;
use crate::grimmory::conn_of;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

/// The milliseconds now, as SQLite tells them (the triggers' clock is this PC's clock, as `db::now()`).
const NOW_MS: &str = "CAST(unixepoch('subsec') * 1000 AS INTEGER)";

/// Version 12: the stamp that tells a phone what changed, and the ids of books that left. Additive only.
pub fn schema_v12() -> String {
    format!(
        "
        ALTER TABLE books ADD COLUMN catalog_at INTEGER NOT NULL DEFAULT 0;
        UPDATE books SET catalog_at = COALESCE(added_at, 0);
        CREATE INDEX IF NOT EXISTS books_catalog_at ON books(catalog_at);
        CREATE INDEX IF NOT EXISTS books_place_at ON books(place_at);
        CREATE TABLE IF NOT EXISTS catalog_gone (id INTEGER PRIMARY KEY, at INTEGER NOT NULL);
        CREATE TRIGGER IF NOT EXISTS books_catalog_new AFTER INSERT ON books BEGIN
            UPDATE books SET catalog_at = {NOW_MS} WHERE id = NEW.id;
            DELETE FROM catalog_gone WHERE id = NEW.id;
        END;
        CREATE TRIGGER IF NOT EXISTS books_catalog_changed AFTER UPDATE OF
            path, rel_dir, format, title, author, size, cover, missing, fraction, read_status, finished_at ON books
        WHEN OLD.path IS NOT NEW.path OR OLD.rel_dir IS NOT NEW.rel_dir OR OLD.format IS NOT NEW.format
            OR OLD.title IS NOT NEW.title OR OLD.author IS NOT NEW.author OR OLD.size IS NOT NEW.size
            OR OLD.cover IS NOT NEW.cover OR OLD.missing IS NOT NEW.missing OR OLD.fraction IS NOT NEW.fraction
            OR OLD.read_status IS NOT NEW.read_status OR OLD.finished_at IS NOT NEW.finished_at
        BEGIN
            UPDATE books SET catalog_at = {NOW_MS} WHERE id = NEW.id;
        END;
        CREATE TRIGGER IF NOT EXISTS books_catalog_gone AFTER DELETE ON books BEGIN
            INSERT OR REPLACE INTO catalog_gone (id, at) VALUES (OLD.id, {NOW_MS});
        END;
        CREATE TRIGGER IF NOT EXISTS custom_cover_set AFTER INSERT ON custom_covers WHEN NEW.key LIKE 'b:%' BEGIN
            UPDATE books SET catalog_at = {NOW_MS} WHERE id = CAST(substr(NEW.key, 3) AS INTEGER);
        END;
        CREATE TRIGGER IF NOT EXISTS custom_cover_changed AFTER UPDATE ON custom_covers WHEN NEW.key LIKE 'b:%' BEGIN
            UPDATE books SET catalog_at = {NOW_MS} WHERE id = CAST(substr(NEW.key, 3) AS INTEGER);
        END;
        CREATE TRIGGER IF NOT EXISTS custom_cover_gone AFTER DELETE ON custom_covers WHEN OLD.key LIKE 'b:%' BEGIN
            UPDATE books SET catalog_at = {NOW_MS} WHERE id = CAST(substr(OLD.key, 3) AS INTEGER);
        END;
        "
    )
}

/// A page of the list holds at most this many books (about 300 bytes each).
pub const PAGE_MAX: usize = 2000;
/// A phone's next look starts this much before the last one's `now`: a book changed while the pages went
/// out is sent again, never missed (sending one twice is harmless, the phone keeps the newer).
const OVERLAP_MS: i64 = 2000;

/// `/katana-sync/v1/library?since=<ms>&after=<id>&limit=<n>`: the books changed since `since` (every book
/// when 0), the next `limit` of them after book `after`. `next` is the `after` for the page that follows,
/// null on the last page; `since` for the phone's next look is the first page's `cursor`.
pub fn library_json(conn: &Connection, since: i64, after: i64, limit: usize) -> rusqlite::Result<Value> {
    let limit = limit.clamp(1, PAGE_MAX);
    let now = crate::db::now();
    let mut st = conn.prepare(
        "SELECT b.id, b.title, b.author, b.format, b.size, b.rel_dir, b.added_at, b.catalog_at, b.cover IS NOT NULL,
                b.fraction, b.read_status, b.finished_at, b.opened_at, b.place_at, b.hash, b.missing <> 0,
                f.path, c.updated_at
         FROM books b
         LEFT JOIN folders f ON f.id = b.folder_id
         LEFT JOIN custom_covers c ON c.key = 'b:' || b.id
         WHERE b.catalog_at > ?1 AND b.id > ?2 AND (?1 > 0 OR b.missing = 0) AND b.path <> ''
         ORDER BY b.id LIMIT ?3",
    )?;
    let rows = st.query_map(params![since, after, limit as i64 + 1], |r| {
        let id: i64 = r.get(0)?;
        let missing: bool = r.get(15)?;
        if missing {
            return Ok(json!({ "id": id, "gone": true }));
        }
        let format: String = r.get::<_, String>(3)?.to_ascii_lowercase();
        let fraction: Option<f64> = r.get(9)?;
        let has_cover: bool = r.get(8)?;
        let custom_at: Option<i64> = r.get(17)?;
        let folder_root: Option<String> = r.get(16)?;
        Ok(json!({
            "id": id,
            "title": r.get::<_, String>(1)?,
            "author": r.get::<_, Option<String>>(2)?,
            "format": format,
            "bookType": book_type(&format),
            "size": r.get::<_, i64>(4)?,
            // the folders under the library folder, "/" between them ("" when the book sits in the folder itself)
            "folder": r.get::<_, String>(5)?.replace('\\', "/"),
            "library": folder_root.as_deref().map(|p| Path::new(p).file_name().map_or(p.to_string(), |n| n.to_string_lossy().into_owned())),
            "addedAt": r.get::<_, i64>(6)?,
            "updatedAt": r.get::<_, i64>(7)?,
            "cover": has_cover || custom_at.is_some(),
            // changes when the cover does, so a phone's saved copy is told apart from the new one
            "coverV": custom_at.unwrap_or(0),
            "percentage": fraction.map(|f| (f.clamp(0.0, 1.0) * 100.0) as f32),
            "readStatus": r.get::<_, Option<String>>(10)?,
            "finishedAt": r.get::<_, Option<i64>>(11)?,
            "lastReadAt": super::api::last_read(r.get(13)?, r.get(11)?).or(r.get::<_, Option<i64>>(12)?.filter(|_| fraction.unwrap_or(0.0) > 0.0)),
            "md5": r.get::<_, Option<String>>(14)?,
        }))
    })?;
    let mut books: Vec<Value> = rows.collect::<rusqlite::Result<_>>()?;
    let next = if books.len() > limit {
        books.truncate(limit);
        books.last().and_then(|b| b["id"].as_i64())
    } else {
        None
    };
    // books taken out of the library for good (their rows are gone), with the first page of a look
    let gone: Vec<i64> = if since > 0 && after == 0 {
        let mut st = conn.prepare("SELECT id FROM catalog_gone WHERE at > ?1 ORDER BY id")?;
        let ids = st.query_map([since], |r| r.get(0))?;
        ids.collect::<rusqlite::Result<_>>()?
    } else {
        vec![]
    };
    let total: i64 = conn.query_row("SELECT count(*) FROM books WHERE missing = 0 AND path <> ''", [], |r| r.get(0))?;
    Ok(json!({
        "cursor": now - OVERLAP_MS,
        "total": total,
        "books": books,
        "gone": gone,
        "next": next,
    }))
}

// ---- covers ----

/// The widest cover a phone gets (its grid shows them at about a third of the screen).
const COVER_MAX_W: u32 = 600;

/// A book's cover at `width` pixels wide as a JPEG (the book's own, or the one given it here), made once
/// and kept in `<covers>/phone/`. Its tag changes when the cover does.
pub fn cover(app: &AppHandle, id: i64, width: u32) -> Result<(Vec<u8>, String), (u16, &'static str)> {
    let width = width.clamp(64, COVER_MAX_W);
    let lib = app.state::<crate::library::Library>();
    let (own, custom): (Option<String>, Option<String>) = {
        let conn = lib.db.0.lock().unwrap();
        let own = conn
            .query_row("SELECT cover FROM books WHERE id = ?1 AND missing = 0", [id], |r| r.get::<_, Option<String>>(0))
            .optional()
            .ok()
            .flatten()
            .ok_or((404, "No such book"))?;
        let custom = conn
            .query_row("SELECT path FROM custom_covers WHERE key = ?1", [format!("b:{id}")], |r| r.get::<_, String>(0))
            .optional()
            .ok()
            .flatten();
        (own, custom)
    };
    let source = custom.or(own).map(PathBuf::from).filter(|p| p.is_file()).ok_or((404, "This book has no cover"))?;
    let stamp = std::fs::metadata(&source)
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_millis());
    let tag = format!("\"c{id}-{width}-{stamp}\"");
    let dir = lib.covers_dir.join("phone");
    let small = dir.join(format!("{id}-{width}-{stamp}.jpg"));
    if let Ok(b) = std::fs::read(&small) {
        return Ok((b, tag));
    }
    let img = image::open(&source).map_err(|_| (500, "The cover can't be read"))?;
    let img = if img.width() > width { img.resize(width, u32::MAX, image::imageops::FilterType::Lanczos3) } else { img };
    let mut out = std::io::Cursor::new(Vec::new());
    image::DynamicImage::ImageRgb8(img.to_rgb8())
        .write_with_encoder(image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 88))
        .map_err(|_| (500, "The cover can't be made"))?;
    let bytes = out.into_inner();
    let _ = std::fs::create_dir_all(&dir);
    // an older size of this book's cover goes (only this book's files in this folder of made copies)
    if let Ok(rd) = std::fs::read_dir(&dir) {
        let mine = format!("{id}-{width}-");
        for e in rd.flatten() {
            let n = e.file_name().to_string_lossy().into_owned();
            if n.starts_with(&mine) && e.path() != small {
                let _ = std::fs::remove_file(e.path());
            }
        }
    }
    let _ = std::fs::write(&small, &bytes);
    Ok((bytes, tag))
}

// ---- pages (comics and DjVu) ----

/// `/katana-sync/v1/books/{id}/pages`: how many pages a comic or DjVu book has and their sizes.
pub fn pages_json(app: &AppHandle, id: i64) -> Result<Value, String> {
    let b = crate::pages::open_page_book(app, id)?;
    Ok(json!({ "kind": b.kind, "count": b.sizes.len(), "sizes": b.sizes, "outline": b.outline }))
}

// ---- changes, as they happen ----

/// The longest a phone's `/changes` waits for something to happen before it gets an empty answer.
pub const WAIT_MAX_MS: u64 = 30_000;
const LOOK_EVERY: Duration = Duration::from_millis(700);

/// `/katana-sync/v1/changes?since=<ms>&wait=<ms>`: answers as soon as a reading place moved or the library
/// changed after `since` (at once when something already has), else after `wait`. `places`: the books whose
/// place moved, newest last, each with whether the place came from a device (`fromDevice`) or was read here;
/// `library`: the list changed (the phone asks `/library?since=` for what). `cursor` is the next `since`.
pub fn changes(app: &AppHandle, since: i64, wait_ms: u64) -> Value {
    let until = Instant::now() + Duration::from_millis(wait_ms.min(WAIT_MAX_MS));
    loop {
        let now = crate::db::now();
        let found = {
            let conn = conn_of(app);
            look(&conn, since)
        };
        match found {
            Ok((library, places)) if library || !places.is_empty() || Instant::now() >= until => {
                // A change stamped in this same millisecond after the look still counts next time
                // (at worst one place comes twice, which the phone takes as no news).
                return json!({ "cursor": now - 1, "library": library, "places": places });
            }
            Err(e) => return json!({ "cursor": since, "library": false, "places": [], "problem": e.to_string() }),
            _ => std::thread::sleep(LOOK_EVERY),
        }
    }
}

fn look(conn: &Connection, since: i64) -> rusqlite::Result<(bool, Vec<Value>)> {
    let library: bool = conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM books WHERE catalog_at > ?1) OR EXISTS (SELECT 1 FROM catalog_gone WHERE at > ?1)",
        [since],
        |r| r.get(0),
    )?;
    let mut st = conn.prepare(
        "SELECT id, fraction, place_at, peer_synced_at IS NOT NULL AND peer_synced_at = place_at
         FROM books WHERE place_at > ?1 ORDER BY place_at LIMIT 50",
    )?;
    let places = st
        .query_map([since], |r| {
            Ok(json!({
                "bookId": r.get::<_, i64>(0)?,
                "percentage": r.get::<_, Option<f64>>(1)?.map(|f| (f.clamp(0.0, 1.0) * 100.0) as f32),
                "at": r.get::<_, i64>(2)?,
                "fromDevice": r.get::<_, bool>(3)?,
            }))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok((library, places))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db() -> Connection {
        static N: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
        let n = N.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        let dir = std::env::temp_dir().join(format!("katana-lib-test-{}-{}-{n}", std::process::id(), crate::db::now()));
        std::fs::create_dir_all(&dir).unwrap();
        let d = crate::db::Db::open(&dir.join("katana.db")).unwrap();
        d.0.into_inner().unwrap()
    }

    fn add(conn: &Connection, path: &str, title: &str) -> i64 {
        conn.execute(
            "INSERT INTO books (path, format, title, size, added_at) VALUES (?1, 'epub', ?2, 10, 1)",
            params![path, title],
        )
        .unwrap();
        conn.last_insert_rowid()
    }

    #[test]
    fn whole_list_goes_in_pages() {
        let conn = db();
        for i in 0..5 {
            add(&conn, &format!("D:/b{i}.epub"), &format!("Book {i}"));
        }
        let p1 = library_json(&conn, 0, 0, 2).unwrap();
        assert_eq!(p1["books"].as_array().unwrap().len(), 2);
        assert_eq!(p1["total"], 5);
        let next = p1["next"].as_i64().unwrap();
        let p2 = library_json(&conn, 0, next, 2).unwrap();
        let p3 = library_json(&conn, 0, p2["next"].as_i64().unwrap(), 2).unwrap();
        assert_eq!(p3["books"].as_array().unwrap().len(), 1);
        assert!(p3["next"].is_null());
    }

    #[test]
    fn later_looks_get_only_changes() {
        let conn = db();
        let a = add(&conn, "D:/a.epub", "A");
        let b = add(&conn, "D:/b.epub", "B");
        let first = library_json(&conn, 0, 0, 100).unwrap();
        let since = first["cursor"].as_i64().unwrap() + OVERLAP_MS + 1;
        std::thread::sleep(Duration::from_millis(5));
        // nothing a phone shows changed: no stamp
        conn.execute("UPDATE books SET title = 'A' WHERE id = ?1", [a]).unwrap();
        assert!(library_json(&conn, since, 0, 100).unwrap()["books"].as_array().unwrap().is_empty());
        conn.execute("UPDATE books SET fraction = 0.5 WHERE id = ?1", [b]).unwrap();
        conn.execute("UPDATE books SET missing = 1 WHERE id = ?1", [a]).unwrap();
        let later = library_json(&conn, since, 0, 100).unwrap();
        let books = later["books"].as_array().unwrap();
        assert_eq!(books.len(), 2);
        assert_eq!(books[0]["gone"], true);
        assert_eq!(books[1]["percentage"], 50.0);
        conn.execute("DELETE FROM books WHERE id = ?1", [a]).unwrap();
        assert_eq!(library_json(&conn, since, 0, 100).unwrap()["gone"], json!([a]));
    }

    #[test]
    fn a_moved_place_is_a_change() {
        let conn = db();
        let a = add(&conn, "D:/a.epub", "A");
        let since = crate::db::now();
        assert!(look(&conn, since).unwrap().1.is_empty());
        std::thread::sleep(Duration::from_millis(5));
        conn.execute("UPDATE books SET place_at = ?2, fraction = 0.25 WHERE id = ?1", params![a, since + 10]).unwrap();
        let (library, places) = look(&conn, since).unwrap();
        assert!(library);
        assert_eq!(places[0]["bookId"], a);
        assert_eq!(places[0]["fromDevice"], false);
    }
}
