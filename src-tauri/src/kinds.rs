//! What kind of book each one is, for Home's library pie (Books: Fiction / Non-fiction / Comics / Unsorted).
//!
//! Worked out once per file, when it's read into the library, and kept in `books.kind`:
//! - comics by format (CBZ, CBR, CB7, CBT);
//! - else an EPUB's own subjects (its `dc:subject` words);
//! - else the Project Gutenberg number the file carries (an EPUB's `dc:source` / `dc:identifier`, else a
//!   `pg123` in its path), looked up in the small table built from Project Gutenberg's catalog
//!   (`resources/pg-kinds.bin`, made by `tools/build-pg-kinds.py`; the catalog's metadata is public domain);
//! - else unsorted.
//! Poetry and plays count as fiction. The same words decide it everywhere (`tools/build-pg-kinds.py` too).
//! `NULL` = not looked at yet: books already here when this came in are sorted once, in the background.

use rusqlite::{params, Connection};
use std::path::Path;

/// Schema 15 (with the notes' columns in `notes.rs`): each book's kind; comics are known from the format alone.
pub const SCHEMA_V15: &str = "
ALTER TABLE books ADD COLUMN kind TEXT;
UPDATE books SET kind = 'comics' WHERE lower(format) IN ('cbz', 'cbr', 'cb7', 'cbt');
";

pub const COMIC_FORMATS: &[&str] = &["cbz", "cbr", "cb7", "cbt"];

/// The kinds as the pie names them, in the order the pie lists a tie.
pub const LABELS: &[(&str, &str)] = &[("fiction", "Fiction"), ("nonfiction", "Non-fiction"), ("comics", "Comics"), ("unsorted", "Unsorted")];

pub fn label(kind: Option<&str>) -> &'static str {
    LABELS.iter().find(|(k, _)| Some(*k) == kind).map(|(_, l)| *l).unwrap_or("Unsorted")
}

static PG: &[u8] = include_bytes!("../resources/pg-kinds.bin");

/// A Gutenberg number's kind from the bundled table: `fiction` (poetry and plays too), `nonfiction`, or None
/// when the catalog doesn't have it.
pub fn gutenberg(n: u64) -> Option<&'static str> {
    if PG.len() < 8 || &PG[..4] != b"PGK1" {
        return None;
    }
    let count = u32::from_le_bytes([PG[4], PG[5], PG[6], PG[7]]) as u64;
    if n >= count {
        return None;
    }
    let byte = *PG.get(8 + (n / 4) as usize)?;
    match (byte >> ((n % 4) * 2)) & 3 {
        1 | 3 => Some("fiction"),
        2 => Some("nonfiction"),
        _ => None,
    }
}

const FIC: &[&str] = &["fiction", "stories", "novel", "fairy tale", "fables", "legends", "adventure", "detective", "mystery", "ghost"];
const POE: &[&str] = &["poetry", "poems", "verse", "drama", "plays", "tragedies", "comedies", "sonnets", "ballads"];

fn word_char(c: char) -> bool {
    c.is_alphanumeric() || c == '_'
}

/// "romance" or "romances" ending a word (the catalog's `romances?\b`).
fn romance(l: &str) -> bool {
    l.match_indices("romance").any(|(i, w)| {
        let rest = &l[i + w.len()..];
        let ends = |s: &str| s.chars().next().map_or(true, |c| !word_char(c));
        ends(rest) || rest.strip_prefix('s').is_some_and(ends)
    })
}

fn fiction_words(l: &str) -> bool {
    FIC.iter().any(|w| l.contains(w)) || romance(l)
}

/// A book's kind from its subjects (and its Library of Congress class, for the catalog): fiction (poetry
/// and plays too), non-fiction when there are subjects with none of those words, None with no subjects.
pub fn kind_of(text: &str, locc: &str) -> Option<&'static str> {
    let l = text.to_lowercase();
    let fic = fiction_words(&l);
    if fic || POE.iter().any(|w| l.contains(w)) || locc.starts_with("PZ") {
        return Some("fiction");
    }
    (!text.is_empty()).then_some("nonfiction")
}

/// The words of every `<dc:subject>` in an OPF, joined with " | " (any tags inside taken out).
pub fn subjects(opf: &str) -> String {
    let mut out: Vec<String> = vec![];
    let mut rest = opf;
    while let Some(i) = rest.find("<dc:subject") {
        let after = &rest[i + "<dc:subject".len()..];
        let Some(gt) = after.find('>') else { break };
        let body = &after[gt + 1..];
        let Some(end) = body.find("</dc:subject>") else { break };
        if !after[..gt].ends_with('/') {
            let mut s = String::new();
            let mut in_tag = false;
            for c in body[..end].chars() {
                match c {
                    '<' => in_tag = true,
                    '>' if in_tag => in_tag = false,
                    c if !in_tag => s.push(c),
                    _ => {}
                }
            }
            out.push(s.trim().to_string());
        }
        rest = &body[end..];
    }
    out.join(" | ")
}

fn digits_at(s: &str) -> Option<u64> {
    let d: String = s.chars().take_while(|c| c.is_ascii_digit()).collect();
    if d.is_empty() {
        None
    } else {
        d.parse().ok()
    }
}

/// The first Gutenberg book link in an OPF: gutenberg.org/ebooks/N, /files/N, /etext/N or gutenberg.org/N.
pub fn gutenberg_number_in(opf: &str) -> Option<u64> {
    let l = opf.to_lowercase();
    for (i, w) in l.match_indices("gutenberg.org/") {
        let rest = &l[i + w.len()..];
        for pre in ["ebooks/", "files/", "etext/", ""] {
            if let Some(n) = rest.strip_prefix(pre).and_then(digits_at) {
                return Some(n);
            }
        }
    }
    None
}

/// A `pg123` at the start of a path or of one of its folders or file names.
pub fn gutenberg_number_in_path(path: &str) -> Option<u64> {
    let l = path.to_lowercase();
    l.match_indices("pg").find_map(|(i, _)| {
        let starts = i == 0 || matches!(l.as_bytes()[i - 1], b'\\' | b'/');
        if starts {
            digits_at(&l[i + 2..])
        } else {
            None
        }
    })
}

/// The kind of one file: `fiction`, `nonfiction`, `comics` or `unsorted`. `opf`: an EPUB's package text.
pub fn of_file(path: &str, format: &str, opf: Option<&[u8]>) -> &'static str {
    let format = format.to_lowercase();
    if COMIC_FORMATS.contains(&format.as_str()) {
        return "comics";
    }
    let opf = opf.map(String::from_utf8_lossy);
    let opf = opf.as_deref().unwrap_or("");
    if format == "epub" {
        if let Some(k) = kind_of(&subjects(opf), "") {
            return k;
        }
    }
    let n = gutenberg_number_in(opf).or_else(|| gutenberg_number_in_path(path));
    n.and_then(gutenberg).unwrap_or("unsorted")
}

pub fn set(conn: &Connection, book_id: i64, kind: &str) -> rusqlite::Result<()> {
    conn.execute("UPDATE books SET kind = ?2 WHERE id = ?1", params![book_id, kind])?;
    Ok(())
}

/// Books not sorted yet (`kind IS NULL`): [(id, path, format)].
pub fn unsorted(conn: &Connection, limit: i64) -> rusqlite::Result<Vec<(i64, String, String)>> {
    let mut st = conn.prepare("SELECT id, path, format FROM books WHERE kind IS NULL AND path <> '' ORDER BY id LIMIT ?1")?;
    let rows = st.query_map([limit], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
    rows.collect()
}

/// Sorts every book not sorted yet, a batch at a time on every core, without holding the database while the
/// files are read. Run once at start and after each scan; nothing to do when every book has its kind.
pub fn fill_in_background(app: tauri::AppHandle) {
    use rayon::prelude::*;
    use tauri::{Emitter, Manager};
    static RUNNING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    if RUNNING.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return;
    }
    std::thread::spawn(move || {
        let lib = app.state::<crate::library::Library>();
        let started = std::time::Instant::now();
        let mut n = 0usize;
        loop {
            let batch = match unsorted(&lib.db.0.lock().unwrap(), 400) {
                Ok(b) if !b.is_empty() => b,
                _ => break,
            };
            let found: Vec<(i64, &'static str)> = batch
                .par_iter()
                .map(|(id, path, format)| {
                    let opf = (format.eq_ignore_ascii_case("epub")).then(|| crate::meta::epub_opf(Path::new(path))).flatten();
                    (*id, of_file(path, format, opf.as_deref()))
                })
                .collect();
            let conn = lib.db.0.lock().unwrap();
            let _ = conn.execute_batch("BEGIN");
            for (id, k) in &found {
                let _ = set(&conn, *id, k);
            }
            let _ = conn.execute_batch("COMMIT");
            n += found.len();
        }
        RUNNING.store(false, std::sync::atomic::Ordering::SeqCst);
        if n > 0 {
            eprintln!("katana: {n} books sorted into kinds in {} ms", started.elapsed().as_millis());
            let _ = app.emit("library-changed", ());
        }
    });
}

/// The pie's Books side: [label, books, bytes] for the books here, most books first. Books not sorted
/// yet count as Unsorted (`pending` says how many of those there are).
pub fn pie(conn: &Connection) -> rusqlite::Result<(Vec<(String, i64, i64)>, i64)> {
    let mut by: Vec<(String, i64, i64)> = LABELS.iter().map(|(_, l)| (l.to_string(), 0, 0)).collect();
    let mut pending = 0;
    let mut st = conn.prepare(
        "SELECT kind, COUNT(*), COALESCE(SUM(size), 0) FROM books WHERE missing = 0 AND path <> '' GROUP BY kind",
    )?;
    for r in st.query_map([], |r| Ok((r.get::<_, Option<String>>(0)?, r.get::<_, i64>(1)?, r.get::<_, i64>(2)?)))? {
        let (k, c, b) = r?;
        if k.is_none() {
            pending += c;
        }
        let l = label(k.as_deref());
        if let Some(row) = by.iter_mut().find(|x| x.0 == l) {
            row.1 += c;
            row.2 += b;
        }
    }
    by.retain(|x| x.1 > 0);
    // most books first; a tie keeps the order above
    by.sort_by(|a, b| b.1.cmp(&a.1));
    Ok((by, pending))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_words_decide_as_the_catalog_did() {
        assert_eq!(kind_of("Detective and mystery stories", ""), Some("fiction"));
        assert_eq!(kind_of("English poetry -- 19th century", ""), Some("fiction"));
        assert_eq!(kind_of("Love stories | Romances", ""), Some("fiction"));
        assert_eq!(kind_of("Romance languages -- Grammar", ""), Some("fiction"));
        assert_eq!(kind_of("Romanceros", ""), Some("nonfiction"));
        assert_eq!(kind_of("Juvenile literature", "PZ"), Some("fiction"));
        assert_eq!(kind_of("Natural history -- Juvenile literature", "QH"), Some("nonfiction"));
        assert_eq!(kind_of("", ""), None);
    }

    #[test]
    fn subjects_and_numbers_come_out_of_an_opf() {
        let opf = r#"<metadata><dc:subject>Science fiction</dc:subject>
            <dc:subject id="s2"><b>Space</b> travel</dc:subject><dc:subject/>
            <dc:source>https://www.gutenberg.org/ebooks/84</dc:source></metadata>"#;
        assert_eq!(subjects(opf), "Science fiction | Space travel");
        assert_eq!(gutenberg_number_in(opf), Some(84));
        assert_eq!(gutenberg_number_in("http://www.gutenberg.org/1342"), Some(1342));
        assert_eq!(gutenberg_number_in_path(r"D:\Books\gutenberg\pg2701-images.epub"), Some(2701));
        assert_eq!(gutenberg_number_in_path(r"D:\Books\pg\Moby.epub"), None);
        assert_eq!(gutenberg_number_in_path(r"D:\Books\epg12.epub"), None);
    }

    #[test]
    fn the_table_knows_the_classics() {
        // Frankenstein (84), Pride and Prejudice (1342), Moby Dick (2701): fiction; The Federalist Papers (1404): not
        assert_eq!(gutenberg(84), Some("fiction"));
        assert_eq!(gutenberg(1342), Some("fiction"));
        assert_eq!(gutenberg(2701), Some("fiction"));
        assert_eq!(gutenberg(1404), Some("nonfiction"));
        assert_eq!(gutenberg(0), None);
        assert_eq!(gutenberg(9_999_999), None);
        assert!(PG.len() < 25_000);
    }

    #[test]
    fn a_file_gets_its_kind() {
        assert_eq!(of_file("x.cbt", "CBT", None), "comics");
        assert_eq!(of_file("x.epub", "epub", Some(b"<dc:subject>History</dc:subject>")), "nonfiction");
        assert_eq!(of_file(r"D:\pg84.epub", "epub", Some(b"<metadata/>")), "fiction");
        assert_eq!(of_file(r"D:\pg84.pdf", "pdf", None), "fiction");
        assert_eq!(of_file(r"D:\notes.djvu", "djvu", None), "unsorted");
    }
}
