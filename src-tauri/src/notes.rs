//! Notes (round 3): every highlight is a card of a kind (Idea, Inspiration, Interpretation, Question, Fact,
//! Highlight, or one of his own), with tags, and a place in Review (three cards a day: Keep = back in a
//! month, Let it go = out of Review). A note with no passage is a card with no words from the book
//! (`text` ''), at a place in the book; it stays on this PC and its phones (`sync_state` 'own': never sent to
//! Grimmory, whose highlights need a passage).
//!
//! The card's kind, tags and review place are this app's own: changing them never makes the highlight a
//! change for Grimmory (`changed_at`, not `updated_at`, records them). Removed cards are remembered in
//! `notes_gone` (by triggers, wherever the removal came from) so a phone asking "what changed since" hears
//! of them.
//!
//! Spoilers: the book's words (passages) show only on the Notes page and in the peek. The Journal and Home
//! show his own note text and word meanings only. The peek hides what follows the passage while the passage
//! is at or past his place in the book.

use crate::db::now;
use crate::highlights;
use rusqlite::{params, Connection, OptionalExtension, ToSql};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// Schema 15 (with `books.kind` in `kinds.rs`): each highlight's kind, tags and review place, and the cards
/// removed. Additive only. Highlights that already carry a note become Ideas.
pub const SCHEMA_V15: &str = "
ALTER TABLE highlights ADD COLUMN kind TEXT NOT NULL DEFAULT 'hl';
ALTER TABLE highlights ADD COLUMN tags TEXT NOT NULL DEFAULT '';
ALTER TABLE highlights ADD COLUMN review_at INTEGER;
ALTER TABLE highlights ADD COLUMN review_out INTEGER NOT NULL DEFAULT 0;
ALTER TABLE highlights ADD COLUMN changed_at INTEGER NOT NULL DEFAULT 0;
UPDATE highlights SET kind = 'idea' WHERE trim(COALESCE(note, '')) <> '';
CREATE INDEX IF NOT EXISTS highlights_created ON highlights(created_at);
CREATE TABLE IF NOT EXISTS notes_gone (
    uuid TEXT PRIMARY KEY,
    at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS notes_gone_at ON notes_gone(at);
CREATE TRIGGER IF NOT EXISTS notes_gone_removed AFTER DELETE ON highlights
BEGIN
    INSERT OR REPLACE INTO notes_gone (uuid, at) VALUES (OLD.uuid, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
CREATE TRIGGER IF NOT EXISTS notes_gone_tombstone AFTER UPDATE OF deleted_at ON highlights
    WHEN NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL
BEGIN
    INSERT OR REPLACE INTO notes_gone (uuid, at) VALUES (NEW.uuid, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
";

pub const MONTH_MS: i64 = 30 * 24 * 60 * 60 * 1000;

// ---------- kinds ----------

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Kind {
    pub id: String,
    pub name: String,
    pub color: String,
}

pub fn default_kinds() -> Vec<Kind> {
    [
        ("idea", "Idea", "#ff8a6b"),
        ("insp", "Inspiration", "#ffd84d"),
        ("interp", "Interpretation", "#7cc4ff"),
        ("q", "Question", "#ff9cc8"),
        ("fact", "Fact", "#8fd9a8"),
        ("hl", "Highlight", "#b79cff"),
    ]
    .iter()
    .map(|(id, name, color)| Kind { id: id.to_string(), name: name.to_string(), color: color.to_string() })
    .collect()
}

/// His kinds (setting `notes.kinds`), else the six the app starts with.
pub fn kinds(conn: &Connection) -> Vec<Kind> {
    crate::db::get_setting(conn, "notes.kinds")
        .ok()
        .flatten()
        .and_then(|s| serde_json::from_str::<Vec<Kind>>(&s).ok())
        .filter(|k| !k.is_empty())
        .unwrap_or_else(default_kinds)
}

/// A kind as the Notes page sends it: a new one may come without an id (one is made from its name).
#[derive(Deserialize, Clone, Debug)]
pub struct KindIn {
    #[serde(default)]
    pub id: Option<String>,
    pub name: String,
    pub color: String,
}

fn norm_color(c: &str) -> Option<String> {
    let h = c.trim().strip_prefix('#')?;
    if !h.chars().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    match h.len() {
        6 => Some(format!("#{}", h.to_lowercase())),
        3 => Some(format!("#{}", h.chars().flat_map(|c| [c, c]).collect::<String>().to_lowercase())),
        _ => None,
    }
}

fn id_ok(id: &str) -> bool {
    (1..=24).contains(&id.len()) && id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_' || c == '-')
}

fn slug(name: &str, taken: &[Kind]) -> String {
    let base: String = name.to_lowercase().chars().filter(|c| c.is_ascii_alphanumeric()).take(16).collect();
    let base = if base.is_empty() { "kind".to_string() } else { base };
    let mut id = base.clone();
    let mut n = 2;
    while taken.iter().any(|k| k.id == id) {
        id = format!("{base}{n}");
        n += 1;
    }
    id
}

/// Saves his kinds (renamed, recoloured, added, removed). Highlight (`hl`) always stays: the cards of a
/// kind he removes become Highlights. Answers the kinds as saved.
pub fn set_kinds(conn: &Connection, list: &[KindIn]) -> Result<Vec<Kind>, String> {
    let mut out: Vec<Kind> = vec![];
    for k in list {
        let name: String = k.name.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(40).collect();
        if name.is_empty() {
            return Err("A kind needs a name.".into());
        }
        let color = norm_color(&k.color).ok_or_else(|| format!("\"{}\" isn't a colour like #ff8a6b.", k.color))?;
        let id = match k.id.as_deref().map(|s| s.trim().to_lowercase()).filter(|s| !s.is_empty()) {
            Some(id) if id_ok(&id) => id,
            Some(id) => return Err(format!("\"{id}\" can't be a kind's id (a-z, 0-9, - and _, up to 24).")),
            None => slug(&name, &out),
        };
        if out.iter().any(|o| o.id == id) {
            return Err(format!("Two kinds have the id \"{id}\"."));
        }
        out.push(Kind { id, name, color });
    }
    if !out.iter().any(|k| k.id == "hl") {
        out.push(default_kinds().pop().unwrap());
    }
    let ids = serde_json::to_string(&out.iter().map(|k| k.id.as_str()).collect::<Vec<_>>()).unwrap();
    crate::db::set_setting(conn, "notes.kinds", &serde_json::to_string(&out).unwrap()).map_err(|e| e.to_string())?;
    conn.execute(
        "UPDATE highlights SET kind = 'hl', changed_at = ?1 WHERE kind NOT IN (SELECT value FROM json_each(?2))",
        params![now(), ids],
    )
    .map_err(|e| e.to_string())?;
    Ok(out)
}

fn kind_known(conn: &Connection, id: &str) -> bool {
    kinds(conn).iter().any(|k| k.id == id)
}

/// The kind a phone means: one of this PC's kinds by its id, else by its name in any case ("question" is "q"),
/// else none. A phone's card is never refused for its kind (kinds can be renamed or removed here): with none, a new
/// card gets the default kind and a changed one keeps its own.
pub fn kind_from_peer(conn: &Connection, k: &str) -> Option<String> {
    let k = k.trim();
    let all = kinds(conn);
    all.iter()
        .find(|x| x.id == k)
        .or_else(|| all.iter().find(|x| x.name.to_lowercase() == k.to_lowercase()))
        .map(|x| x.id.clone())
}

// ---------- tags ----------

/// Tags as they come (a list, or words in one string): `#Grief, memory` and `["grief", "#Memory"]` both
/// give `grief memory`. Lowercase, no '#', each once, letters, digits, - and _ only.
#[derive(Deserialize, Clone, Debug)]
#[serde(untagged)]
pub enum TagsIn {
    List(Vec<String>),
    Text(String),
}

pub fn norm_tags(t: &TagsIn) -> String {
    let all: Vec<&str> = match t {
        TagsIn::List(v) => v.iter().map(String::as_str).collect(),
        TagsIn::Text(s) => vec![s.as_str()],
    };
    let mut out: Vec<String> = vec![];
    for s in all {
        for w in s.split(|c: char| c.is_whitespace() || c == ',' || c == ';') {
            let w: String = w
                .trim_start_matches('#')
                .to_lowercase()
                .chars()
                .filter(|c| c.is_alphanumeric() || *c == '-' || *c == '_')
                .take(40)
                .collect();
            if !w.is_empty() && !out.contains(&w) && out.len() < 20 {
                out.push(w);
            }
        }
    }
    out.join(" ")
}

pub fn split_tags(s: &str) -> Vec<String> {
    s.split_whitespace().map(String::from).collect()
}

// ---------- the cards ----------

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    pub id: i64,
    pub uuid: String,
    pub book_id: i64,
    pub book_title: Option<String>,
    pub book_author: Option<String>,
    pub kind: String,
    pub tags: Vec<String>,
    /// the passage ('' for a note with no passage)
    pub text: String,
    /// his own words
    pub note: Option<String>,
    pub chapter: Option<String>,
    pub page: Option<String>,
    pub fraction: Option<f64>,
    pub cfi: String,
    pub color: String,
    pub style: String,
    pub created_at: i64,
    /// the last change of any kind (its words, look, kind, tags or review)
    pub updated_at: i64,
    pub review_at: Option<i64>,
    pub review_out: bool,
}

const NOTE_COLS: &str = "h.id, h.uuid, h.book_id, b.title, b.author, h.kind, h.tags, h.text, h.note, h.chapter, h.page_label,
    h.fraction, h.cfi, h.color, h.style, h.created_at, MAX(h.updated_at, h.changed_at), h.review_at, h.review_out";
const NOTE_FROM: &str = "FROM highlights h LEFT JOIN books b ON b.id = h.book_id";

/// The cards' columns without the book's (title and author come after from `book_names`: a look-up per book, not
/// per card, which on 20,000 cards is most of the time a list takes).
fn bare_cols() -> String {
    NOTE_COLS.replace("b.title, b.author", "NULL, NULL")
}

/// Title, author, cover, format and place of each of these books, in one pass (ids are numbers: safe in the SQL).
type BookInfo = (String, Option<String>, Option<String>, String, Option<f64>);
fn book_info(conn: &Connection, ids: impl IntoIterator<Item = i64>) -> rusqlite::Result<BTreeMap<i64, BookInfo>> {
    let ids: Vec<i64> = ids.into_iter().collect::<std::collections::BTreeSet<_>>().into_iter().collect();
    let mut out = BTreeMap::new();
    for part in ids.chunks(500) {
        let list = part.iter().map(|i| i.to_string()).collect::<Vec<_>>().join(",");
        let mut st = conn.prepare(&format!("SELECT id, title, author, cover, format, fraction FROM books WHERE id IN ({list})"))?;
        let rows = st.query_map([], |r| Ok((r.get::<_, i64>(0)?, (r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?))))?;
        for row in rows {
            let (id, info) = row?;
            out.insert(id, info);
        }
    }
    Ok(out)
}

fn book_names(conn: &Connection, notes: &mut [Note]) -> rusqlite::Result<()> {
    let info = book_info(conn, notes.iter().map(|n| n.book_id))?;
    for n in notes.iter_mut() {
        if let Some((title, author, ..)) = info.get(&n.book_id) {
            n.book_title = Some(title.clone());
            n.book_author = author.clone();
        }
    }
    Ok(())
}

fn note_row(r: &rusqlite::Row) -> rusqlite::Result<Note> {
    Ok(Note {
        id: r.get(0)?,
        uuid: r.get(1)?,
        book_id: r.get(2)?,
        book_title: r.get(3)?,
        book_author: r.get(4)?,
        kind: r.get(5)?,
        tags: split_tags(&r.get::<_, String>(6)?),
        text: r.get(7)?,
        note: r.get(8)?,
        chapter: r.get(9)?,
        page: r.get(10)?,
        fraction: r.get(11)?,
        cfi: r.get(12)?,
        color: r.get(13)?,
        style: r.get(14)?,
        created_at: r.get(15)?,
        updated_at: r.get(16)?,
        review_at: r.get(17)?,
        review_out: r.get::<_, i64>(18)? != 0,
    })
}

pub fn get(conn: &Connection, id: i64) -> rusqlite::Result<Option<Note>> {
    conn.query_row(&format!("SELECT {NOTE_COLS} {NOTE_FROM} WHERE h.id = ?1 AND h.deleted_at IS NULL"), [id], note_row).optional()
}

pub fn by_uuid(conn: &Connection, uuid: &str) -> rusqlite::Result<Option<Note>> {
    conn.query_row(&format!("SELECT {NOTE_COLS} {NOTE_FROM} WHERE h.uuid = ?1 AND h.deleted_at IS NULL"), [uuid], note_row).optional()
}

#[derive(Deserialize, Default, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Filter {
    pub book_id: Option<i64>,
    pub kind: Option<String>,
    pub tag: Option<String>,
    pub q: Option<String>,
}

fn like(s: &str) -> String {
    format!("%{}%", s.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_"))
}

/// The cards, filtered: one book's in reading order, else everyone's newest first.
pub fn list(conn: &Connection, f: &Filter) -> rusqlite::Result<Vec<Note>> {
    let mut wh = vec!["h.deleted_at IS NULL".to_string()];
    let mut p: Vec<Box<dyn ToSql>> = vec![];
    if let Some(b) = f.book_id {
        p.push(Box::new(b));
        wh.push(format!("h.book_id = ?{}", p.len()));
    }
    if let Some(k) = f.kind.as_deref().map(str::trim).filter(|k| !k.is_empty()) {
        p.push(Box::new(k.to_string()));
        wh.push(format!("h.kind = ?{}", p.len()));
    }
    if let Some(t) = f.tag.as_deref().map(|t| norm_tags(&TagsIn::Text(t.to_string()))).filter(|t| !t.is_empty()) {
        for one in t.split(' ') {
            p.push(Box::new(format!("% {} %", one.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_"))));
            wh.push(format!("(' ' || h.tags || ' ') LIKE ?{} ESCAPE '\\'", p.len()));
        }
    }
    if let Some(q) = f.q.as_deref().map(str::trim).filter(|q| !q.is_empty()) {
        p.push(Box::new(like(q.trim_start_matches('#'))));
        let n = p.len();
        wh.push(format!(
            "(h.text LIKE ?{n} ESCAPE '\\' OR h.note LIKE ?{n} ESCAPE '\\' OR h.chapter LIKE ?{n} ESCAPE '\\'
              OR h.tags LIKE ?{n} ESCAPE '\\'
              OR h.book_id IN (SELECT id FROM books WHERE title LIKE ?{n} ESCAPE '\\' OR author LIKE ?{n} ESCAPE '\\'))"
        ));
    }
    let order = if f.book_id.is_some() {
        "h.fraction IS NULL, h.fraction, h.created_at, h.id"
    } else {
        "h.created_at DESC, h.id DESC"
    };
    let sql = format!("SELECT {} FROM highlights h WHERE {} ORDER BY {order}", bare_cols(), wh.join(" AND "));
    let mut st = conn.prepare(&sql)?;
    let refs: Vec<&dyn ToSql> = p.iter().map(|b| b.as_ref()).collect();
    let mut notes = st.query_map(refs.as_slice(), note_row)?.collect::<rusqlite::Result<Vec<_>>>()?;
    book_names(conn, &mut notes)?;
    Ok(notes)
}

/// A book with cards, for the Notes page's book list.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct NotesBook {
    pub book_id: i64,
    pub title: String,
    pub author: Option<String>,
    pub cover: Option<String>,
    pub format: String,
    pub fraction: Option<f64>,
    pub notes: i64,
    /// cards of each kind: {kind: n}
    pub kinds: BTreeMap<String, i64>,
    /// its tags, most used first: [tag, n]
    pub tags: Vec<(String, i64)>,
    /// its newest card's last change
    pub latest: i64,
}

pub fn books(conn: &Connection) -> rusqlite::Result<Vec<NotesBook>> {
    let mut by: BTreeMap<i64, NotesBook> = BTreeMap::new();
    let mut tags: BTreeMap<i64, BTreeMap<String, i64>> = BTreeMap::new();
    // the cards first, then each book once (joining the books row to every card is most of the time on many cards)
    let mut st = conn.prepare(
        "SELECT h.book_id, h.kind, h.tags, MAX(h.created_at, h.updated_at, h.changed_at)
         FROM highlights h WHERE h.deleted_at IS NULL",
    )?;
    let cards = st
        .query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, i64>(3)?)))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let mut info = book_info(conn, cards.iter().map(|c| c.0))?;
    for (id, kind, t, at) in cards {
        // a card whose book row is gone has no book to show under
        let b = match by.entry(id) {
            std::collections::btree_map::Entry::Occupied(e) => e.into_mut(),
            std::collections::btree_map::Entry::Vacant(e) => {
                let Some((title, author, cover, format, fraction)) = info.remove(&id) else { continue };
                e.insert(NotesBook {
                    book_id: id,
                    title,
                    author,
                    cover,
                    format,
                    fraction,
                    notes: 0,
                    kinds: BTreeMap::new(),
                    tags: vec![],
                    latest: 0,
                })
            }
        };
        b.notes += 1;
        *b.kinds.entry(kind).or_default() += 1;
        b.latest = b.latest.max(at);
        for one in t.split_whitespace() {
            *tags.entry(id).or_default().entry(one.to_string()).or_default() += 1;
        }
    }
    let mut out: Vec<NotesBook> = by
        .into_values()
        .map(|mut b| {
            let mut t: Vec<(String, i64)> = tags.remove(&b.book_id).unwrap_or_default().into_iter().collect();
            t.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
            b.tags = t;
            b
        })
        .collect();
    out.sort_by(|a, b| b.latest.cmp(&a.latest).then(a.title.cmp(&b.title)));
    Ok(out)
}

/// A card's kind, tags or note changed. A kind it doesn't know is refused. The note is a change for Grimmory
/// (as on the highlight); the kind and tags are not. Answers the card, None when it's gone.
pub fn update(
    conn: &Connection,
    id: i64,
    kind: Option<&str>,
    tags: Option<&TagsIn>,
    note: Option<&str>,
) -> Result<Option<Note>, String> {
    if get(conn, id).map_err(|e| e.to_string())?.is_none() {
        return Ok(None);
    }
    let Some(old) = highlights::get(conn, id).map_err(|e| e.to_string())? else { return Ok(None) };
    if let Some(k) = kind {
        if !kind_known(conn, k) {
            return Err(format!("There's no kind \"{k}\"."));
        }
    }
    if kind.is_some() || tags.is_some() {
        conn.execute(
            "UPDATE highlights SET kind = COALESCE(?2, kind), tags = COALESCE(?3, tags), changed_at = ?4 WHERE id = ?1",
            params![id, kind, tags.map(norm_tags), now()],
        )
        .map_err(|e| e.to_string())?;
    }
    if let Some(n) = note {
        if old.note.as_deref().unwrap_or("") != n.trim() {
            highlights::update(conn, id, &old.color, &old.style, Some(n)).map_err(|e| e.to_string())?;
        }
    }
    get(conn, id).map_err(|e| e.to_string())
}

/// A note with no passage, from the reader: his words at a place in the book.
#[derive(Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct NewNote {
    pub book_id: i64,
    pub note: String,
    pub kind: Option<String>,
    pub tags: Option<TagsIn>,
    pub cfi: Option<String>,
    pub fraction: Option<f64>,
    pub chapter: Option<String>,
    pub page: Option<String>,
    /// a phone's own id for it, kept so the same card is one card on both
    pub uuid: Option<String>,
}

pub fn add(conn: &Connection, n: &NewNote) -> Result<Note, String> {
    let words = n.note.trim();
    if words.is_empty() {
        return Err("A note needs words.".into());
    }
    let kind = n.kind.as_deref().map(str::trim).filter(|k| !k.is_empty()).unwrap_or("idea");
    if !kind_known(conn, kind) {
        return Err(format!("There's no kind \"{kind}\"."));
    }
    let there: bool = conn.query_row("SELECT 1 FROM books WHERE id = ?1", [n.book_id], |_| Ok(())).optional().map_err(|e| e.to_string())?.is_some();
    if !there {
        return Err("The book isn't in the library any more.".into());
    }
    if let Some(u) = n.uuid.as_deref().filter(|u| !u.trim().is_empty()) {
        if let Some(have) = by_uuid(conn, u.trim()).map_err(|e| e.to_string())? {
            return Ok(have);
        }
    }
    let t = now();
    conn.execute(
        "INSERT INTO highlights (uuid, book_id, cfi, text, chapter, fraction, page_label, color, style, note, created_at, updated_at,
                                 sync_state, kind, tags, changed_at)
         VALUES (?1, ?2, ?3, '', ?4, ?5, ?6, 'yellow', 'highlight', ?7, ?8, ?8, 'own', ?9, ?10, ?8)",
        params![
            n.uuid.as_deref().map(str::trim).filter(|u| !u.is_empty()).map(String::from).unwrap_or_else(crate::marks::new_uuid),
            n.book_id,
            n.cfi.as_deref().unwrap_or("").trim(),
            n.chapter.as_deref().map(str::trim).filter(|s| !s.is_empty()),
            n.fraction.filter(|f| f.is_finite()).map(|f| f.clamp(0.0, 1.0)),
            n.page.as_deref().map(str::trim).filter(|s| !s.is_empty()),
            words,
            t,
            kind,
            n.tags.as_ref().map(norm_tags).unwrap_or_default(),
        ],
    )
    .map_err(|e| e.to_string())?;
    get(conn, conn.last_insert_rowid()).map_err(|e| e.to_string())?.ok_or_else(|| "The note wasn't saved.".into())
}

/// A card's kind and tags when it's made as a highlight (from the reader or a phone).
pub fn set_kind_tags(conn: &Connection, id: i64, kind: Option<&str>, tags: Option<&TagsIn>) -> Result<(), String> {
    if let Some(k) = kind {
        if !kind_known(conn, k) {
            return Err(format!("There's no kind \"{k}\"."));
        }
    }
    if kind.is_some() || tags.is_some() {
        conn.execute(
            "UPDATE highlights SET kind = COALESCE(?2, kind), tags = COALESCE(?3, tags), changed_at = ?4 WHERE id = ?1",
            params![id, kind, tags.map(norm_tags), now()],
        )
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// A review place set from a phone (`reviewAt` ms or null, `reviewOut`).
pub fn set_review(conn: &Connection, id: i64, at: Option<Option<i64>>, out: Option<bool>) -> rusqlite::Result<()> {
    if at.is_none() && out.is_none() {
        return Ok(());
    }
    conn.execute(
        "UPDATE highlights SET review_at = CASE WHEN ?2 THEN ?3 ELSE review_at END, review_out = COALESCE(?4, review_out),
             changed_at = ?5 WHERE id = ?1",
        params![id, at.is_some(), at.flatten(), out.map(|b| b as i64), now()],
    )?;
    Ok(())
}

// ---------- Review ----------

fn reviewed_today(conn: &Connection, today: &str) -> Vec<i64> {
    crate::db::get_setting(conn, "notes.reviewed")
        .ok()
        .flatten()
        .and_then(|s| serde_json::from_str::<(String, Vec<i64>)>(&s).ok())
        .filter(|(d, _)| d == today)
        .map(|(_, ids)| ids)
        .unwrap_or_default()
}

/// Today's Review: up to `n` cards a day (fewer once some were marked today, none when the day's are done),
/// the longest waiting first (never reviewed ones by their day, the rest by the day they came due).
pub fn review_queue(conn: &Connection, n: i64, now_ms: i64, today: &str) -> rusqlite::Result<Vec<Note>> {
    let left = (n.clamp(0, 50) - reviewed_today(conn, today).len() as i64).max(0);
    let mut st = conn.prepare(&format!(
        "SELECT {NOTE_COLS} {NOTE_FROM} WHERE h.deleted_at IS NULL AND h.review_out = 0 AND (h.review_at IS NULL OR h.review_at <= ?1)
         ORDER BY COALESCE(h.review_at, h.created_at), h.id LIMIT ?2"
    ))?;
    let rows = st.query_map(params![now_ms, left], note_row)?;
    rows.collect()
}

/// Keep: back in a month. Let it go: out of Review for good. Answers the card.
pub fn review_mark(conn: &Connection, id: i64, keep: bool, now_ms: i64, today: &str) -> rusqlite::Result<Option<Note>> {
    if get(conn, id)?.is_none() {
        return Ok(None);
    }
    if keep {
        conn.execute("UPDATE highlights SET review_at = ?2, changed_at = ?3 WHERE id = ?1", params![id, now_ms + MONTH_MS, now_ms])?;
    } else {
        conn.execute("UPDATE highlights SET review_out = 1, changed_at = ?2 WHERE id = ?1", params![id, now_ms])?;
    }
    let mut done = reviewed_today(conn, today);
    if !done.contains(&id) {
        done.push(id);
    }
    crate::db::set_setting(conn, "notes.reviewed", &serde_json::to_string(&(today, done)).unwrap())?;
    get(conn, id)
}

// ---------- what changed, for a phone ----------

/// The cards changed after `since` (ms; 0 = all), and the ones removed since then (none for a first ask).
pub fn changed_since(conn: &Connection, since: i64) -> rusqlite::Result<(Vec<Note>, Vec<String>)> {
    // 2 s of overlap, as /library does: a change in the same millisecond as the last answer isn't missed
    let from = if since > 0 { since - 2000 } else { i64::MIN };
    let mut st = conn.prepare(&format!(
        "SELECT {} FROM highlights h WHERE h.deleted_at IS NULL AND MAX(h.created_at, h.updated_at, h.changed_at) > ?1
         ORDER BY h.id",
        bare_cols()
    ))?;
    let mut notes = st.query_map([from], note_row)?.collect::<rusqlite::Result<Vec<_>>>()?;
    book_names(conn, &mut notes)?;
    let gone = if since > 0 {
        let mut st = conn.prepare(
            "SELECT g.uuid FROM notes_gone g WHERE g.at > ?1
               AND NOT EXISTS (SELECT 1 FROM highlights h WHERE h.uuid = g.uuid AND h.deleted_at IS NULL) ORDER BY g.at",
        )?;
        let rows = st.query_map([from], |r| r.get(0))?;
        rows.collect::<rusqlite::Result<Vec<String>>>()?
    } else {
        vec![]
    };
    Ok((notes, gone))
}

// ---------- export ----------

fn one_line(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn kind_name(kinds: &[Kind], id: &str) -> String {
    kinds.iter().find(|k| k.id == id).map(|k| k.name.clone()).unwrap_or_else(|| id.to_string())
}

fn place(n: &Note) -> Option<String> {
    match (&n.page, n.fraction) {
        (Some(p), _) if !p.trim().is_empty() => Some(format!("p. {}", p.trim())),
        (_, Some(f)) => Some(format!("{}%", (f * 100.0).round() as i64)),
        _ => None,
    }
}

/// Cards as Markdown: one book's (`title` its title, `author`), or several books' under each book's title.
/// Each card: the passage as a quote (none for a note with no passage), then its kind, tags and page, then
/// his note.
pub fn markdown(title: &str, author: Option<&str>, notes: &[Note], kinds: &[Kind], day: &str, one_book: bool) -> String {
    let mut out = format!("# {}\n", one_line(title));
    if let Some(a) = author.filter(|a| !a.trim().is_empty()) {
        out.push_str(&format!("*{}*\n", one_line(a)));
    }
    out.push_str(&format!(
        "\nExported from Katana Desk on {day}: {} card{}.\n",
        notes.len(),
        if notes.len() == 1 { "" } else { "s" }
    ));
    // books in title order, each in reading order
    let mut by_book: BTreeMap<(String, i64), Vec<&Note>> = BTreeMap::new();
    for n in notes {
        let t = n.book_title.clone().unwrap_or_default();
        by_book.entry((t.to_lowercase(), n.book_id)).or_default().push(n);
    }
    for (_, mut cards) in by_book {
        cards.sort_by(|a, b| {
            a.fraction.unwrap_or(f64::MAX).partial_cmp(&b.fraction.unwrap_or(f64::MAX)).unwrap_or(std::cmp::Ordering::Equal).then(a.created_at.cmp(&b.created_at))
        });
        let h2 = if one_book { "##" } else { "###" };
        if !one_book {
            let c = cards[0];
            out.push_str(&format!("\n## {}\n", one_line(c.book_title.as_deref().unwrap_or("A book"))));
            if let Some(a) = c.book_author.as_deref().filter(|a| !a.trim().is_empty()) {
                out.push_str(&format!("*{}*\n", one_line(a)));
            }
        }
        let mut chapter: Option<String> = None;
        for n in cards {
            let c = n.chapter.as_deref().map(one_line).filter(|s| !s.is_empty());
            if c.is_some() && c != chapter {
                out.push_str(&format!("\n{h2} {}\n", c.clone().unwrap()));
                chapter = c;
            }
            out.push('\n');
            if !n.text.trim().is_empty() {
                for line in n.text.trim().lines() {
                    let l = line.trim();
                    out.push_str(if l.is_empty() { ">\n" } else { "> " });
                    if !l.is_empty() {
                        out.push_str(l);
                        out.push('\n');
                    }
                }
                out.push('\n');
            }
            let mut head = vec![format!("**{}**", kind_name(kinds, &n.kind))];
            if !n.tags.is_empty() {
                head.push(n.tags.iter().map(|t| format!("#{t}")).collect::<Vec<_>>().join(" "));
            }
            if let Some(p) = place(n) {
                head.push(p);
            }
            out.push_str(&head.join(" · "));
            out.push('\n');
            if let Some(w) = n.note.as_deref().filter(|w| !w.trim().is_empty()) {
                out.push_str(&w.trim().replace("\r\n", "\n"));
                out.push('\n');
            }
        }
    }
    out.trim_end().to_string() + "\n"
}

fn csv_field(s: &str) -> String {
    if s.contains([',', '"', '\n', '\r']) {
        format!("\"{}\"", s.replace('"', "\"\""))
    } else {
        s.to_string()
    }
}

fn local_time(ms: i64) -> String {
    use chrono::TimeZone;
    chrono::Local.timestamp_millis_opt(ms).earliest().map(|t| t.format("%Y-%m-%d %H:%M").to_string()).unwrap_or_default()
}

/// Every card given, one a row (UTF-8 with a byte-order mark, so Excel reads its accents right).
pub fn csv(notes: &[Note], kinds: &[Kind]) -> String {
    let mut out = String::from("\u{feff}Book,Author,Chapter,Page,Place,Kind,Tags,Passage,Note,Created,Id\r\n");
    for n in notes {
        let row = [
            n.book_title.clone().unwrap_or_default(),
            n.book_author.clone().unwrap_or_default(),
            n.chapter.clone().unwrap_or_default(),
            n.page.clone().unwrap_or_default(),
            n.fraction.map(|f| format!("{}%", (f * 100.0).round() as i64)).unwrap_or_default(),
            kind_name(kinds, &n.kind),
            n.tags.iter().map(|t| format!("#{t}")).collect::<Vec<_>>().join(" "),
            n.text.trim().to_string(),
            n.note.clone().unwrap_or_default().trim().to_string(),
            local_time(n.created_at),
            n.uuid.clone(),
        ];
        out.push_str(&row.iter().map(|f| csv_field(f)).collect::<Vec<_>>().join(","));
        out.push_str("\r\n");
    }
    out
}

/// What an export holds and what it's called: `scope` book (with `book_id`), kind (with `kind`) or all;
/// `format` md or csv. Answers (file name, contents).
pub fn export(conn: &Connection, scope: &str, format: &str, book_id: Option<i64>, kind: Option<&str>, day: &str, long_day: &str) -> Result<(String, String), String> {
    let kinds = kinds(conn);
    let mut f = Filter::default();
    let (title, author, one_book, stem) = match scope {
        "book" => {
            let id = book_id.ok_or("Which book?")?;
            let (title, author): (String, Option<String>) = conn
                .query_row("SELECT title, author FROM books WHERE id = ?1", [id], |r| Ok((r.get(0)?, r.get(1)?)))
                .optional()
                .map_err(|e| e.to_string())?
                .ok_or("The book isn't in the library any more.")?;
            f.book_id = Some(id);
            let stem = format!("{title} notes");
            (title, author, true, stem)
        }
        "kind" => {
            let k = kind.map(str::trim).filter(|k| !k.is_empty()).ok_or("Which kind?")?;
            f.kind = Some(k.to_string());
            let t = format!("{} cards", kind_name(&kinds, k));
            let stem = format!("Katana {t}");
            (t, None, false, stem)
        }
        _ => ("Katana notes".to_string(), None, false, "Katana notes".to_string()),
    };
    let notes = list(conn, &f).map_err(|e| e.to_string())?;
    let ext = if format == "csv" { "csv" } else { "md" };
    let body = if ext == "csv" { csv(&notes, &kinds) } else { markdown(&title, author.as_deref(), &notes, &kinds, long_day, one_book) };
    let name = highlights::file_name(&stem, day);
    let name = name.strip_suffix(".md").unwrap_or(&name).to_string() + "." + ext;
    Ok((name, body))
}

// ---------- the peek ----------

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Peek {
    /// the paragraphs before the passage's (up to about 600 characters)
    pub before: String,
    /// the passage's paragraph; cut after the passage when `hidden`
    pub para: String,
    /// the passage inside `para`, [start, end) in UTF-16 units (JavaScript's and Kotlin's string indices)
    pub mark: [usize; 2],
    /// the paragraphs after (about 600 characters); null when `hidden`
    pub after: Option<String>,
    /// the passage is at or past his place in the book: nothing after it is shown
    pub hidden: bool,
    pub chapter: Option<String>,
    pub page: Option<String>,
}

/// What the peek needs from the database, taken before the book's file is read.
pub struct PeekAsk {
    pub note: Note,
    pub path: String,
    pub format: String,
    pub book_fraction: Option<f64>,
    pub finished: bool,
}

pub fn peek_ask(conn: &Connection, id: i64) -> rusqlite::Result<Option<PeekAsk>> {
    let Some(note) = get(conn, id)? else { return Ok(None) };
    let b = conn
        .query_row("SELECT path, format, fraction, finished_at IS NOT NULL FROM books WHERE id = ?1", [note.book_id], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, Option<f64>>(2)?, r.get::<_, bool>(3)?))
        })
        .optional()?;
    let Some((path, format, book_fraction, finished)) = b else { return Ok(None) };
    Ok(Some(PeekAsk { note, path, format, book_fraction, finished }))
}

/// The passage is at or past his place: a finished book hides nothing; an unknown place hides.
pub fn is_hidden(hl_fraction: Option<f64>, book_fraction: Option<f64>, finished: bool) -> bool {
    if finished {
        return false;
    }
    match (hl_fraction, book_fraction) {
        (Some(h), Some(b)) => h >= b - 1e-9,
        _ => true,
    }
}

fn u16len(s: &str) -> usize {
    s.encode_utf16().count()
}

/// A UTF-16 index back to a byte index (clamped to the string).
fn byte_at(s: &str, u: usize) -> usize {
    let mut n = 0;
    for (i, c) in s.char_indices() {
        if n >= u {
            return i;
        }
        n += c.len_utf16();
    }
    s.len()
}

fn clip_start(s: &str, max: usize) -> String {
    let chars: Vec<char> = s.chars().collect();
    if chars.len() <= max {
        return s.to_string();
    }
    let tail: String = chars[chars.len() - max..].iter().collect();
    let tail = match tail.find(' ') {
        Some(i) if i < 40 => tail[i + 1..].to_string(),
        _ => tail,
    };
    format!("…{tail}")
}

fn clip_end(s: &str, max: usize) -> String {
    let chars: Vec<char> = s.chars().collect();
    if chars.len() <= max {
        return s.to_string();
    }
    let head: String = chars[..max].iter().collect();
    let head = match head.rfind(' ') {
        Some(i) if head.len() - i < 40 => head[..i].to_string(),
        _ => head,
    };
    format!("{head}…")
}

/// The peek for a card: its paragraph from the book, the passage marked in it, and what comes before and after.
/// EPUBs are read around the card's place (its CFI, else the passage's words); other formats give the passage
/// alone.
pub fn peek(a: &PeekAsk) -> Peek {
    let n = &a.note;
    let hidden = is_hidden(n.fraction, a.book_fraction, a.finished);
    let passage = n.text.split_whitespace().collect::<Vec<_>>().join(" ");
    let alone = Peek {
        before: String::new(),
        para: passage.clone(),
        mark: [0, u16len(&passage)],
        after: if hidden { None } else { Some(String::new()) },
        hidden,
        chapter: n.chapter.clone(),
        page: n.page.clone(),
    };
    if !a.format.eq_ignore_ascii_case("epub") {
        return alone;
    }
    let Some(found) = epub_peek::find(std::path::Path::new(&a.path), &n.cfi, &passage) else { return alone };
    let (blocks, i, mut mark, at) = found;
    // a card with no fraction of its own: where its passage is in the book, from the book itself
    let hidden = if n.fraction.is_none() { is_hidden(at, a.book_fraction, a.finished) } else { hidden };
    let mut para = blocks[i].clone();
    let mut before: Vec<&str> = vec![];
    let mut len = 0;
    for b in blocks[..i].iter().rev() {
        if len > 600 || before.len() >= 2 {
            break;
        }
        len += b.chars().count();
        before.push(b);
    }
    before.reverse();
    let before = clip_start(&before.join("\n\n"), 600);
    let after = if hidden {
        para.truncate(byte_at(&para, mark[1]));
        mark[1] = mark[1].min(u16len(&para));
        None
    } else {
        let mut next: Vec<&str> = vec![];
        let mut len = 0;
        for b in &blocks[i + 1..] {
            if len > 600 || next.len() >= 2 {
                break;
            }
            len += b.chars().count();
            next.push(b);
        }
        Some(clip_end(&next.join("\n\n"), 600))
    };
    Peek { before, para, mark, after, hidden, chapter: n.chapter.clone(), page: n.page.clone() }
}

/// Finding a passage in an EPUB: its page from the CFI's spine step, the paragraph from the CFI's path (as
/// foliate-js and Grimmory's reader write them), and the words themselves when the path doesn't land.
mod epub_peek {
    use quick_xml::events::Event;
    use quick_xml::Reader;
    use std::path::Path;

    pub enum N {
        El { name: String, kids: Vec<N> },
        Tx(String),
    }

    fn local(name: &[u8]) -> String {
        let s = String::from_utf8_lossy(name).to_lowercase();
        match s.rsplit_once(':') {
            Some((_, l)) => l.to_string(),
            None => s,
        }
    }

    fn entity(name: &str) -> String {
        if let Some(num) = name.strip_prefix('#') {
            let v = match num.strip_prefix('x').or_else(|| num.strip_prefix('X')) {
                Some(h) => u32::from_str_radix(h, 16).ok(),
                None => num.parse::<u32>().ok(),
            };
            return v.and_then(char::from_u32).map(String::from).unwrap_or_default();
        }
        match name {
            "amp" => "&",
            "lt" => "<",
            "gt" => ">",
            "quot" => "\"",
            "apos" => "'",
            "nbsp" => "\u{a0}",
            "mdash" => "—",
            "ndash" => "–",
            "hellip" => "…",
            "lsquo" => "‘",
            "rsquo" => "’",
            "ldquo" => "“",
            "rdquo" => "”",
            "shy" => "\u{ad}",
            "copy" => "©",
            _ => "",
        }
        .to_string()
    }

    fn line_ends(s: &str) -> String {
        if s.contains('\r') {
            s.replace("\r\n", "\n").replace('\r', "\n")
        } else {
            s.to_string()
        }
    }

    /// The page as a tree of elements and text (the html element at the top).
    pub fn parse(bytes: &[u8]) -> Option<N> {
        let mut rd = Reader::from_reader(bytes);
        rd.config_mut().check_end_names = false;
        let mut stack: Vec<(String, Vec<N>)> = vec![("#doc".into(), vec![])];
        let mut buf = Vec::new();
        loop {
            match rd.read_event_into(&mut buf) {
                Ok(Event::Start(e)) => stack.push((local(e.name().as_ref()), vec![])),
                Ok(Event::Empty(e)) => {
                    let name = local(e.name().as_ref());
                    stack.last_mut()?.1.push(N::El { name, kids: vec![] });
                }
                Ok(Event::End(_)) => {
                    if stack.len() > 1 {
                        let (name, kids) = stack.pop()?;
                        stack.last_mut()?.1.push(N::El { name, kids });
                    }
                }
                // line ends as a browser's XML parser hands them over (CR LF and a lone CR are one LF), so the
                // CFI's character offsets count the same
                Ok(Event::Text(t)) => {
                    if let Ok(s) = t.decode() {
                        stack.last_mut()?.1.push(N::Tx(line_ends(&s)));
                    }
                }
                Ok(Event::CData(t)) => stack.last_mut()?.1.push(N::Tx(line_ends(&String::from_utf8_lossy(&t)))),
                Ok(Event::GeneralRef(r)) => {
                    let name = String::from_utf8_lossy(r.as_ref()).to_string();
                    stack.last_mut()?.1.push(N::Tx(entity(&name)));
                }
                Ok(Event::Eof) | Err(_) => break,
                _ => {}
            }
            buf.clear();
        }
        while stack.len() > 1 {
            let (name, kids) = stack.pop()?;
            stack.last_mut()?.1.push(N::El { name, kids });
        }
        let (_, kids) = stack.pop()?;
        kids.into_iter().find(|k| matches!(k, N::El { .. }))
    }

    /// One CFI step: its index and, on the last one, the character offset.
    #[derive(Debug, Clone, PartialEq)]
    pub struct Step {
        pub i: usize,
        pub off: Option<usize>,
    }

    fn steps(s: &str) -> Vec<Step> {
        // assertions ([id], [text]) and side bias (;s=a) are not needed here
        let mut clean = String::new();
        let mut depth = 0;
        for c in s.chars() {
            match c {
                '[' => depth += 1,
                ']' if depth > 0 => depth -= 1,
                _ if depth == 0 => clean.push(c),
                _ => {}
            }
        }
        let clean = clean.split(';').next().unwrap_or("").to_string();
        clean
            .split('/')
            .filter(|p| !p.is_empty())
            .filter_map(|p| {
                let (i, off) = match p.split_once(':') {
                    Some((a, b)) => (a, b.split('~').next().and_then(|x| x.parse().ok())),
                    None => (p.split('~').next().unwrap_or(p), None),
                };
                Some(Step { i: i.parse().ok()?, off })
            })
            .collect()
    }

    /// A CFI as (spine index, start path, end path) inside the page; a CFI that isn't a range has the same
    /// start and end.
    pub fn parse_cfi(cfi: &str) -> Option<(usize, Vec<Step>, Vec<Step>)> {
        let inner = cfi.trim().strip_prefix("epubcfi(")?.strip_suffix(')')?;
        let mut parts = vec![];
        let mut depth = 0;
        let mut cur = String::new();
        for c in inner.chars() {
            match c {
                '[' => {
                    depth += 1;
                    cur.push(c)
                }
                ']' => {
                    depth -= 1;
                    cur.push(c)
                }
                ',' if depth == 0 => parts.push(std::mem::take(&mut cur)),
                _ => cur.push(c),
            }
        }
        parts.push(cur);
        let (book, inside) = parts[0].split_once('!')?;
        let spine = steps(book);
        let item = spine.get(1)?.i;
        if item < 2 || item % 2 == 1 {
            return None;
        }
        let base = steps(inside);
        let (start, end) = match (parts.get(1), parts.get(2)) {
            (Some(a), Some(b)) => {
                let mut s = base.clone();
                s.extend(steps(a));
                let mut e = base;
                e.extend(steps(b));
                (s, e)
            }
            _ => (base.clone(), base),
        };
        Some((item / 2 - 1, start, end))
    }

    /// A point inside the page: an element (by its address in the tree), the run of text it points at
    /// (None = the element's start) and the offset in that run (UTF-16 units).
    #[derive(Debug, Clone, PartialEq)]
    pub struct Point {
        pub el: Vec<usize>,
        pub run: Option<usize>,
        pub off: usize,
    }

    /// Follows a path from the html element: even steps are element children (2 = the first), an odd step
    /// the run of text between them (1 = before the first element).
    pub fn resolve(root: &N, path: &[Step]) -> Option<Point> {
        let mut el: Vec<usize> = vec![];
        let mut node = root;
        for (k, st) in path.iter().enumerate() {
            let last = k + 1 == path.len();
            let N::El { kids, .. } = node else { return None };
            if st.i % 2 == 0 {
                let want = st.i / 2;
                let (pos, child) = kids.iter().enumerate().filter(|(_, c)| matches!(c, N::El { .. })).nth(want.checked_sub(1)?)?;
                el.push(pos);
                node = child;
                if last {
                    return Some(Point { el, run: None, off: 0 });
                }
            } else {
                return Some(Point { el, run: Some((st.i - 1) / 2), off: st.off.unwrap_or(0) });
            }
        }
        Some(Point { el, run: None, off: 0 })
    }

    const BLOCKS: &[&str] = &[
        "p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "li", "blockquote", "pre", "td", "th", "dd", "dt", "figcaption",
        "section", "article", "aside", "header", "footer", "body", "table", "tr", "ul", "ol", "dl", "figure", "hr", "nav",
    ];

    /// The page as paragraphs of plain text (whitespace folded), and where the two points fall in them:
    /// (paragraph, UTF-16 offset).
    pub struct Flat {
        pub blocks: Vec<String>,
        pub hits: [Option<(usize, usize)>; 2],
        buf: String,
        targets: [Option<Point>; 2],
        run_len: std::collections::HashMap<(Vec<usize>, usize), usize>,
    }

    impl Flat {
        fn push(&mut self, c: char) {
            if matches!(c, ' ' | '\t' | '\n' | '\r' | '\x0c') {
                if !self.buf.is_empty() && !self.buf.ends_with(' ') && !self.buf.ends_with('\n') {
                    self.buf.push(' ');
                }
            } else if c != '\u{ad}' {
                self.buf.push(c);
            }
        }
        fn flush(&mut self) {
            let t = self.buf.trim_end().to_string();
            self.buf.clear();
            // an empty paragraph isn't one: a point in it falls at the start of the next
            if !t.is_empty() {
                self.blocks.push(t);
            }
        }
        fn here(&self) -> (usize, usize) {
            (self.blocks.len(), self.buf.encode_utf16().count())
        }
        fn mark(&mut self, which: usize) {
            if self.hits[which].is_none() {
                self.hits[which] = Some(self.here());
            }
        }
        fn walk(&mut self, n: &N, addr: &mut Vec<usize>) {
            let N::El { name, kids } = n else { return };
            let block = BLOCKS.contains(&name.as_str());
            if matches!(name.as_str(), "head" | "script" | "style" | "title") {
                return;
            }
            if block {
                self.flush();
            }
            if name == "br" {
                self.buf.push('\n');
            }
            for w in 0..2 {
                if let Some(t) = &self.targets[w] {
                    if t.el == *addr && t.run.is_none() {
                        self.mark(w);
                    }
                }
            }
            let mut run = 0;
            for (pos, kid) in kids.iter().enumerate() {
                match kid {
                    N::Tx(s) => {
                        let want: Vec<(usize, usize)> = (0..2)
                            .filter_map(|w| self.targets[w].as_ref().filter(|t| t.el == *addr && t.run == Some(run)).map(|t| (w, t.off)))
                            .collect();
                        if want.is_empty() {
                            for c in s.chars() {
                                self.push(c);
                            }
                        } else {
                            // the run's offsets count from the run's start, across its text pieces
                            let mut u = self.run_len.get(&(addr.clone(), run)).copied().unwrap_or(0);
                            for c in s.chars() {
                                for (w, off) in &want {
                                    if u >= *off {
                                        self.mark(*w);
                                    }
                                }
                                self.push(c);
                                u += c.len_utf16();
                            }
                            for (w, off) in &want {
                                if u >= *off {
                                    self.mark(*w);
                                }
                            }
                            self.run_len.insert((addr.clone(), run), u);
                        }
                    }
                    N::El { .. } => {
                        run += 1;
                        addr.push(pos);
                        self.walk(kid, addr);
                        addr.pop();
                    }
                }
            }
            if block {
                self.flush();
            }
        }
    }

    // the length so far of each text run holding a point (a run can be several pieces: text, &amp;, text)
    impl Flat {
        fn new(targets: [Option<Point>; 2]) -> Flat {
            Flat { blocks: vec![], hits: [None, None], buf: String::new(), targets, run_len: Default::default() }
        }
    }

    pub fn flatten(root: &N, targets: [Option<Point>; 2]) -> Flat {
        let mut f = Flat::new(targets);
        let mut addr = vec![];
        f.walk(root, &mut addr);
        f.flush();
        f
    }

    fn norm(s: &str) -> String {
        s.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase()
    }

    /// Where the passage's words are in the paragraphs: (paragraph, start, end) in UTF-16 units.
    fn search(blocks: &[String], passage: &str, near: Option<usize>) -> Option<(usize, usize, usize)> {
        let p = norm(passage);
        if p.is_empty() {
            return None;
        }
        let head: String = p.chars().take(80).collect();
        let mut order: Vec<usize> = (0..blocks.len()).collect();
        if let Some(n) = near {
            order.sort_by_key(|i| (*i as i64 - n as i64).abs());
        }
        for i in order {
            let b = blocks[i].to_lowercase();
            // lowercase keeps the same UTF-16 lengths for the letters books use; fall back to the original if not
            let b = if b.encode_utf16().count() == blocks[i].encode_utf16().count() { b } else { blocks[i].clone() };
            let flat = b.replace('\n', " ");
            if let Some(at) = flat.find(&head) {
                let s = flat[..at].encode_utf16().count();
                let e = (s + p.encode_utf16().count()).min(flat.encode_utf16().count());
                return Some((i, s, e));
            }
        }
        None
    }

    /// A page's size in the zip (its unpacked bytes), as foliate-js weighs pages for the book's fraction.
    fn size_of(z: &mut zip::ZipArchive<std::fs::File>, name: &str) -> u64 {
        let i = z.index_for_name(name).or_else(|| {
            // some books differ in case between the manifest and the zip
            let lower = name.to_lowercase();
            let real = z.file_names().find(|n| n.to_lowercase() == lower)?.to_string();
            z.index_for_name(&real)
        });
        i.and_then(|i| z.by_index(i).ok().map(|f| f.size())).unwrap_or(0)
    }

    /// Where a place is in the book, 0..1: the pages before it by size, and its share of its own page by text.
    fn fraction_at(sizes: &[u64], page: usize, blocks: &[String], b: usize, s: usize) -> Option<f64> {
        let total: u64 = sizes.iter().sum();
        if total == 0 {
            return None;
        }
        let before: u64 = sizes[..page].iter().sum();
        let text: usize = blocks.iter().map(|x| x.encode_utf16().count()).sum();
        let upto: usize = blocks[..b].iter().map(|x| x.encode_utf16().count()).sum::<usize>() + s;
        let inside = if text == 0 { 0.0 } else { upto as f64 / text as f64 };
        Some(((before as f64 + inside * sizes[page] as f64) / total as f64).clamp(0.0, 1.0))
    }

    /// The page's paragraphs, the passage's paragraph, its [start, end) in it, and where it is in the book
    /// (0..1, from the pages' sizes: for a card that has no fraction of its own).
    pub fn find(path: &Path, cfi: &str, passage: &str) -> Option<(Vec<String>, usize, [usize; 2], Option<f64>)> {
        let mut z = zip::ZipArchive::new(std::fs::File::open(path).ok()?).ok()?;
        let spine = crate::meta::epub_spine(&mut z)?;
        let sizes: Vec<u64> = spine.iter().map(|n| size_of(&mut z, n)).collect();
        let done = |blocks: Vec<String>, page: usize, b: usize, mark: [usize; 2]| {
            let at = fraction_at(&sizes, page, &blocks, b, mark[0]);
            Some((blocks, b, mark, at))
        };
        let parsed = parse_cfi(cfi).filter(|(item, _, _)| *item < spine.len());
        let mut pages: Vec<usize> = (0..spine.len()).collect();
        // the page the CFI names; then, when its words aren't found there, the rest of the book (a few pages
        // either side first)
        if let Some((item, _, _)) = &parsed {
            pages.sort_by_key(|p| (*p as i64 - *item as i64).abs());
        }
        for (k, page) in pages.iter().enumerate() {
            if k > 0 && passage.trim().is_empty() {
                break;
            }
            let Some(bytes) = crate::meta::epub_file(&mut z, &spine[*page]) else { continue };
            let Some(root) = parse(&bytes) else { continue };
            let targets = match (&parsed, k) {
                (Some((_, s, e)), 0) => [resolve(&root, s), resolve(&root, e)],
                _ => [None, None],
            };
            let flat = flatten(&root, targets);
            if flat.blocks.is_empty() {
                continue;
            }
            if let [Some((b, s)), end] = flat.hits {
                let b = b.min(flat.blocks.len() - 1);
                let blen = flat.blocks[b].encode_utf16().count();
                let s = s.min(blen);
                let e = match end {
                    Some((eb, e)) if eb == b => e.min(blen).max(s),
                    Some(_) => blen,
                    None => (s + passage.encode_utf16().count()).min(blen),
                };
                // the CFI's place holds the passage's first words, or there are no words to check
                let got = flat.blocks[b].encode_utf16().skip(s).take(e - s).collect::<Vec<u16>>();
                let got = String::from_utf16_lossy(&got);
                let want: String = norm(passage).chars().take(24).collect();
                if want.is_empty() || norm(&got).starts_with(&want) || norm(&got).contains(&want) {
                    return done(flat.blocks, *page, b, [s, e]);
                }
                if let Some((i, s, e)) = search(&flat.blocks, passage, Some(b)) {
                    return done(flat.blocks, *page, i, [s, e]);
                }
                continue;
            }
            if let Some((i, s, e)) = search(&flat.blocks, passage, None) {
                return done(flat.blocks, *page, i, [s, e]);
            }
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::epub_peek::parse_cfi;
    use super::*;

    /// Run on a copy of a real library (opened read-only): `KATANA_TIMING_DB=<katana.db> cargo test --release --lib
    /// timings_on_a_real_library -- --ignored --nocapture`. Each figure is the best of 5 runs.
    #[test]
    #[ignore]
    fn timings_on_a_real_library() {
        let Ok(p) = std::env::var("KATANA_TIMING_DB") else { return };
        let c = Connection::open_with_flags(&p, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).unwrap();
        let n_books: i64 = c.query_row("SELECT count(*) FROM books", [], |r| r.get(0)).unwrap();
        let cards: i64 = c.query_row("SELECT count(*) FROM highlights WHERE deleted_at IS NULL", [], |r| r.get(0)).unwrap();
        eprintln!("{n_books} books, {cards} cards");
        let now = crate::db::now();
        let today = chrono::Local::now().date_naive();
        let time = |name: &str, f: &dyn Fn() -> usize| {
            let mut best = f64::MAX;
            let mut n = 0;
            for _ in 0..5 {
                let t = std::time::Instant::now();
                n = f();
                best = best.min(t.elapsed().as_secs_f64() * 1000.0);
            }
            eprintln!("{name:<38} {best:>8.2} ms  ({n})");
        };
        time("notes_list (all)", &|| list(&c, &Filter::default()).unwrap().len());
        time("notes_list (one book)", &|| list(&c, &Filter { book_id: Some(53), ..Default::default() }).unwrap().len());
        time("notes_list (kind idea)", &|| list(&c, &Filter { kind: Some("idea".into()), ..Default::default() }).unwrap().len());
        time("notes_list (tag mood)", &|| list(&c, &Filter { tag: Some("mood".into()), ..Default::default() }).unwrap().len());
        time("notes_list (search \"holmes\")", &|| list(&c, &Filter { q: Some("holmes".into()), ..Default::default() }).unwrap().len());
        time("notes_books", &|| books(&c).unwrap().len());
        time("/notes since=0 (changed_since)", &|| changed_since(&c, 0).unwrap().0.len());
        time("journal (28 days)", &|| crate::journal::days(&c, today, 28, now).unwrap().len());
        time("journal (365 days)", &|| crate::journal::days(&c, today, 365, now).unwrap().len());
        time("journal_books (month)", &|| crate::journal::book_rows(&c, today, "month").unwrap().len());
        time("journal_books (all)", &|| crate::journal::book_rows(&c, today, "all").unwrap().len());
        time("home_dashboard", &|| crate::home::home_dashboard(&c, now).map(|h| h.library.kinds.len()).unwrap());
        time("kinds pie", &|| crate::kinds::pie(&c).unwrap().0.len());
    }

    fn db() -> Connection {
        crate::highlights::tests_db()
    }

    fn hl(c: &Connection, cfi: &str, text: &str, note: Option<&str>) -> i64 {
        highlights::add(
            c,
            &highlights::NewHighlight {
                book_id: 1,
                cfi,
                text,
                chapter: Some("One"),
                fraction: Some(0.2),
                page_label: None,
                color: "yellow",
                style: "highlight",
                note,
                kind: None,
                tags: None,
            },
        )
        .unwrap()
        .id
    }

    #[test]
    fn the_upgrade_makes_noted_highlights_ideas() {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(
            "CREATE TABLE books (id INTEGER PRIMARY KEY, title TEXT, author TEXT, cover TEXT, format TEXT, fraction REAL,
                grimmory_id INTEGER, missing INTEGER NOT NULL DEFAULT 0);
             INSERT INTO books (id, title, format) VALUES (1, 'A', 'epub');",
        )
        .unwrap();
        c.execute_batch(crate::marks::SCHEMA_V3).unwrap();
        c.execute_batch(crate::highlights::SCHEMA_V4).unwrap();
        c.execute(
            "INSERT INTO highlights (uuid, book_id, cfi, text, note, created_at, updated_at) VALUES
                ('a', 1, 'x', 'words', '  ', 1, 1), ('b', 1, 'y', 'more', 'mine', 2, 2), ('c', 1, 'z', 'last', NULL, 3, 3)",
            [],
        )
        .unwrap();
        c.execute_batch(SCHEMA_V15).unwrap();
        let k: Vec<(String, String, String, Option<i64>, i64)> = c
            .prepare("SELECT uuid, kind, tags, review_at, review_out FROM highlights ORDER BY uuid")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))
            .unwrap()
            .map(Result::unwrap)
            .collect();
        assert_eq!(
            k,
            vec![
                ("a".into(), "hl".into(), "".into(), None, 0),
                ("b".into(), "idea".into(), "".into(), None, 0),
                ("c".into(), "hl".into(), "".into(), None, 0)
            ]
        );
    }

    /// A phone may send a kind by its id or its name; one this PC doesn't have (any more) is none, never an error.
    #[test]
    fn a_phones_kind_is_found_by_id_or_name() {
        let c = db();
        assert_eq!(kind_from_peer(&c, "q").as_deref(), Some("q"));
        assert_eq!(kind_from_peer(&c, "question").as_deref(), Some("q"));
        assert_eq!(kind_from_peer(&c, " Inspiration ").as_deref(), Some("insp"));
        assert_eq!(kind_from_peer(&c, "zzz"), None);
        // removed here: none
        let list: Vec<KindIn> =
            default_kinds().into_iter().filter(|k| k.id != "q").map(|k| KindIn { id: Some(k.id), name: k.name, color: k.color }).collect();
        set_kinds(&c, &list).unwrap();
        assert_eq!(kind_from_peer(&c, "question"), None);
    }

    #[test]
    fn kinds_can_be_renamed_recoloured_added_and_removed() {
        let c = db();
        assert_eq!(kinds(&c), default_kinds());
        let q = hl(&c, "epubcfi(/6/4!/4/2,/1:0,/1:5)", "words", None);
        update(&c, q, Some("q"), None, None).unwrap();
        let mut list: Vec<KindIn> = default_kinds()
            .into_iter()
            .filter(|k| k.id != "q" && k.id != "hl")
            .map(|k| KindIn { id: Some(k.id), name: k.name, color: k.color })
            .collect();
        list[0].name = "  Big   idea ".into();
        list[0].color = "#ABC".into();
        list.push(KindIn { id: None, name: "Quote!".into(), color: "#123456".into() });
        let saved = set_kinds(&c, &list).unwrap();
        assert_eq!(saved[0], Kind { id: "idea".into(), name: "Big idea".into(), color: "#aabbcc".into() });
        assert_eq!(saved[4].id, "quote");
        // Highlight stays, at the end
        assert_eq!(saved.last().unwrap().id, "hl");
        assert_eq!(kinds(&c), saved);
        // the Question card became a Highlight
        assert_eq!(get(&c, q).unwrap().unwrap().kind, "hl");
        assert!(set_kinds(&c, &[KindIn { id: None, name: "x".into(), color: "red".into() }]).is_err());
        assert!(set_kinds(&c, &[KindIn { id: Some("A B".into()), name: "x".into(), color: "#fff".into() }]).is_err());
        assert!(update(&c, q, Some("nope"), None, None).is_err());
    }

    #[test]
    fn tags_are_lowercase_words_without_hashes() {
        assert_eq!(norm_tags(&TagsIn::Text("#Grief, memory  #grief".into())), "grief memory");
        assert_eq!(norm_tags(&TagsIn::List(vec!["#Memory".into(), "c++".into(), "".into()])), "memory c");
    }

    #[test]
    fn the_list_filters_by_book_kind_tag_and_words() {
        let c = db();
        c.execute("INSERT INTO books (id, title, format) VALUES (2, 'Second', 'epub')", []).unwrap();
        let a = hl(&c, "epubcfi(/6/4!/4/2,/1:0,/1:5)", "solitary as an oyster", Some("Scrooge"));
        let b = hl(&c, "epubcfi(/6/4!/4/4,/1:0,/1:5)", "bah humbug", None);
        update(&c, a, None, Some(&TagsIn::Text("#cold #people".into())), None).unwrap();
        update(&c, b, Some("q"), Some(&TagsIn::Text("people".into())), None).unwrap();
        let own = add(&c, &NewNote { book_id: 2, note: "My own thought".into(), tags: Some(TagsIn::Text("#people".into())), ..Default::default() }).unwrap();
        let ids = |f: Filter| list(&c, &f).unwrap().iter().map(|n| n.id).collect::<Vec<_>>();
        assert_eq!(ids(Filter::default()), vec![own.id, b, a]);
        assert_eq!(ids(Filter { book_id: Some(1), ..Default::default() }), vec![a, b]);
        assert_eq!(ids(Filter { kind: Some("idea".into()), ..Default::default() }), vec![own.id, a]);
        assert_eq!(ids(Filter { tag: Some("#People".into()), ..Default::default() }), vec![own.id, b, a]);
        assert_eq!(ids(Filter { tag: Some("cold".into()), ..Default::default() }), vec![a]);
        assert_eq!(ids(Filter { tag: Some("peo".into()), ..Default::default() }), Vec::<i64>::new());
        assert_eq!(ids(Filter { q: Some("HUMBUG".into()), ..Default::default() }), vec![b]);
        assert_eq!(ids(Filter { q: Some("second".into()), ..Default::default() }), vec![own.id]);
        assert_eq!(ids(Filter { q: Some("100%".into()), ..Default::default() }), Vec::<i64>::new());
        let n = get(&c, a).unwrap().unwrap();
        assert_eq!((n.kind.as_str(), n.tags.clone(), n.book_title.as_deref()), ("idea", vec!["cold".to_string(), "people".to_string()], Some("A")));
        // the note with no passage: no words from the book, stays off Grimmory
        assert_eq!((own.text.as_str(), own.kind.as_str()), ("", "idea"));
        let st: String = c.query_row("SELECT sync_state FROM highlights WHERE id = ?1", [own.id], |r| r.get(0)).unwrap();
        assert_eq!(st, "own");
        // and isn't drawn in the reader as a highlight
        assert_eq!(highlights::list(&c, 2).unwrap().len(), 0);
        let books = books(&c).unwrap();
        assert_eq!(books.len(), 2);
        let first = books.iter().find(|x| x.book_id == 1).unwrap();
        assert_eq!((first.notes, first.kinds.get("q").copied(), first.tags[0].clone()), (2, Some(1), ("people".to_string(), 2)));
        assert_eq!(first.title, "A");
        // the book's title comes with every card, whichever way the list is asked for
        let titled = |v: Vec<Note>| v.iter().all(|n| n.book_title.is_some()) && !v.is_empty();
        assert!(titled(list(&c, &Filter::default()).unwrap()));
        assert!(titled(list(&c, &Filter { q: Some("HUMBUG".into()), ..Default::default() }).unwrap()));
        assert!(titled(changed_since(&c, 0).unwrap().0));
        assert_eq!(list(&c, &Filter { book_id: Some(1), ..Default::default() }).unwrap()[0].book_title.as_deref(), Some("A"));
        assert!(add(&c, &NewNote { book_id: 1, note: "  ".into(), ..Default::default() }).is_err());
        assert!(add(&c, &NewNote { book_id: 1, note: "x".into(), kind: Some("zzz".into()), ..Default::default() }).is_err());
    }

    #[test]
    fn kind_and_tags_are_not_a_change_for_grimmory_but_the_note_is() {
        let c = db();
        let a = hl(&c, "epubcfi(/6/4!/4/2,/1:0,/1:5)", "words", None);
        c.execute("UPDATE highlights SET sync_state = 'synced', remote_id = 3, updated_at = 5 WHERE id = ?1", [a]).unwrap();
        update(&c, a, Some("fact"), Some(&TagsIn::List(vec!["x".into()])), None).unwrap();
        let (st, up): (String, i64) = c.query_row("SELECT sync_state, updated_at FROM highlights WHERE id = ?1", [a], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
        assert_eq!((st.as_str(), up), ("synced", 5));
        assert!(get(&c, a).unwrap().unwrap().updated_at > 5);
        update(&c, a, None, None, Some("a thought")).unwrap();
        let st: String = c.query_row("SELECT sync_state FROM highlights WHERE id = ?1", [a], |r| r.get(0)).unwrap();
        assert_eq!(st, "dirty");
        assert_eq!(get(&c, a).unwrap().unwrap().note.as_deref(), Some("a thought"));
    }

    #[test]
    fn review_gives_three_a_day_keep_brings_back_in_a_month_let_go_never() {
        let c = db();
        let ids: Vec<i64> = (0..5).map(|i| hl(&c, &format!("epubcfi(/6/4!/4/{},/1:0,/1:5)", 2 * i + 2), "w", None)).collect();
        for (k, id) in ids.iter().enumerate() {
            c.execute("UPDATE highlights SET created_at = ?2 WHERE id = ?1", params![id, 1000 + k as i64]).unwrap();
        }
        let now_ms = 1_800_000_000_000;
        let q = review_queue(&c, 3, now_ms, "2027-01-15").unwrap();
        assert_eq!(q.iter().map(|n| n.id).collect::<Vec<_>>(), ids[..3].to_vec());
        let kept = review_mark(&c, ids[0], true, now_ms, "2027-01-15").unwrap().unwrap();
        assert_eq!(kept.review_at, Some(now_ms + MONTH_MS));
        let gone = review_mark(&c, ids[1], false, now_ms, "2027-01-15").unwrap().unwrap();
        assert!(gone.review_out);
        // two marked today: one more today
        assert_eq!(review_queue(&c, 3, now_ms, "2027-01-15").unwrap().iter().map(|n| n.id).collect::<Vec<_>>(), vec![ids[2]]);
        review_mark(&c, ids[2], true, now_ms, "2027-01-15").unwrap();
        assert!(review_queue(&c, 3, now_ms, "2027-01-15").unwrap().is_empty());
        // the next day: the two left
        assert_eq!(review_queue(&c, 3, now_ms + 86_400_000, "2027-01-16").unwrap().iter().map(|n| n.id).collect::<Vec<_>>(), vec![ids[3], ids[4]]);
        // a month on, the kept ones are back first; the one let go never
        let later = review_queue(&c, 10, now_ms + MONTH_MS, "2027-02-14").unwrap().iter().map(|n| n.id).collect::<Vec<_>>();
        assert!(later.contains(&ids[0]) && later.contains(&ids[2]) && !later.contains(&ids[1]));
        assert!(review_mark(&c, 9999, true, now_ms, "2027-01-15").unwrap().is_none());
    }

    #[test]
    fn exports_as_markdown_and_csv() {
        let c = db();
        let a = hl(&c, "epubcfi(/6/4!/4/2,/1:0,/1:5)", "solitary as an oyster", Some("Scrooge, \"cold\""));
        update(&c, a, None, Some(&TagsIn::Text("cold".into())), None).unwrap();
        c.execute("UPDATE highlights SET page_label = '12' WHERE id = ?1", [a]).unwrap();
        add(&c, &NewNote { book_id: 1, note: "Why so cold?".into(), kind: Some("q".into()), fraction: Some(0.5), chapter: Some("Two".into()), ..Default::default() }).unwrap();
        let (name, md) = export(&c, "book", "md", Some(1), None, "2026-12-05", "5 December 2026").unwrap();
        assert_eq!(name, "A notes 2026-12-05.md");
        assert_eq!(
            md,
            "# A\n\nExported from Katana Desk on 5 December 2026: 2 cards.\n\n## One\n\n> solitary as an oyster\n\n\
             **Idea** · #cold · p. 12\nScrooge, \"cold\"\n\n## Two\n\n**Question** · 50%\nWhy so cold?\n"
        );
        let (name, csv) = export(&c, "all", "csv", None, None, "2026-12-05", "5 December 2026").unwrap();
        assert_eq!(name, "Katana notes 2026-12-05.csv");
        let lines: Vec<&str> = csv.split("\r\n").collect();
        assert_eq!(lines[0], "\u{feff}Book,Author,Chapter,Page,Place,Kind,Tags,Passage,Note,Created,Id");
        assert!(lines.iter().any(|l| l.starts_with("A,,One,12,20%,Idea,#cold,solitary as an oyster,\"Scrooge, \"\"cold\"\"\",")));
        assert!(lines.iter().any(|l| l.starts_with("A,,Two,,50%,Question,,,Why so cold?,")));
        let (name, md) = export(&c, "kind", "md", None, Some("q"), "2026-12-05", "5 December 2026").unwrap();
        assert_eq!(name, "Katana Question cards 2026-12-05.md");
        assert!(md.starts_with("# Question cards\n\nExported from Katana Desk on 5 December 2026: 1 card.\n\n## A\n"));
        assert!(export(&c, "book", "md", None, None, "d", "d").is_err());
    }

    #[test]
    fn what_changed_since_and_what_went() {
        let c = db();
        let a = hl(&c, "epubcfi(/6/4!/4/2,/1:0,/1:5)", "one", None);
        let b = hl(&c, "epubcfi(/6/4!/4/4,/1:0,/1:5)", "two", None);
        let (all, gone) = changed_since(&c, 0).unwrap();
        assert_eq!((all.len(), gone.len()), (2, 0));
        let ub = get(&c, b).unwrap().unwrap().uuid;
        let t = now() + 5000;
        c.execute("UPDATE highlights SET created_at = 1, updated_at = 1 WHERE id IN (?1, ?2)", [a, b]).unwrap();
        assert!(changed_since(&c, t).unwrap().0.is_empty());
        update(&c, a, Some("fact"), None, None).unwrap();
        highlights::remove(&c, b).unwrap();
        let (ch, gone) = changed_since(&c, now() - 1000).unwrap();
        assert_eq!(ch.iter().map(|n| n.id).collect::<Vec<_>>(), vec![a]);
        assert_eq!(gone, vec![ub]);
        // a tombstone (Grimmory has it) counts as gone too
        c.execute("UPDATE highlights SET remote_id = 9 WHERE id = ?1", [a]).unwrap();
        highlights::remove(&c, a).unwrap();
        assert_eq!(changed_since(&c, now() - 1000).unwrap().1.len(), 2);
    }

    #[test]
    fn the_peek_hides_what_comes_after_his_place() {
        assert!(is_hidden(Some(0.5), Some(0.5), false));
        assert!(is_hidden(Some(0.6), Some(0.5), false));
        assert!(!is_hidden(Some(0.4), Some(0.5), false));
        assert!(!is_hidden(Some(0.9), Some(0.5), true));
        assert!(is_hidden(None, Some(0.5), false));
        assert!(is_hidden(Some(0.1), None, false));
    }

    fn epub(dir: &std::path::Path) -> std::path::PathBuf {
        epub_of(
            dir,
            "peek.epub",
            "<?xml version=\"1.0\"?><html xmlns=\"http://www.w3.org/1999/xhtml\"><head><title>Two</title></head><body>
             <h2>Stave One</h2>
             <p>Marley was dead: to begin with.</p>
             <p>Oh! But he was a tight-fisted hand at the grindstone, <i>Scrooge</i>! Hard and sharp as flint,
                and solitary as an oyster.</p>
             <p>The cold within him froze his old features.</p>
             <p>External heat &amp; cold had little influence on Scrooge.</p>
             </body></html>"
                .as_bytes(),
        )
    }

    /// A two-page EPUB: a cover page, then `two`.
    fn epub_of(dir: &std::path::Path, name: &str, two: &[u8]) -> std::path::PathBuf {
        use std::io::Write;
        let p = dir.join(name);
        let mut z = zip::ZipWriter::new(std::fs::File::create(&p).unwrap());
        let o = zip::write::SimpleFileOptions::default();
        z.start_file("mimetype", o).unwrap();
        z.write_all(b"application/epub+zip").unwrap();
        z.start_file("META-INF/container.xml", o).unwrap();
        z.write_all(br#"<?xml version="1.0"?><container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>"#).unwrap();
        z.start_file("OEBPS/content.opf", o).unwrap();
        z.write_all(br#"<package><manifest><item id="c1" href="one.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="two.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>"#).unwrap();
        z.start_file("OEBPS/one.xhtml", o).unwrap();
        z.write_all(b"<html><head><title>x</title></head><body><p>Cover.</p></body></html>").unwrap();
        z.start_file("OEBPS/two.xhtml", o).unwrap();
        z.write_all(two).unwrap();
        z.finish().unwrap();
        p
    }

    fn peek_of(path: &std::path::Path, cfi: &str, text: &str, hl: Option<f64>, book: f64) -> Peek {
        peek(&PeekAsk {
            note: Note {
                id: 1,
                uuid: "u".into(),
                book_id: 1,
                book_title: None,
                book_author: None,
                kind: "hl".into(),
                tags: vec![],
                text: text.into(),
                note: None,
                chapter: None,
                page: None,
                fraction: hl,
                cfi: cfi.into(),
                color: "yellow".into(),
                style: "highlight".into(),
                created_at: 0,
                updated_at: 0,
                review_at: None,
                review_out: false,
            },
            path: path.to_string_lossy().to_string(),
            format: "epub".into(),
            book_fraction: Some(book),
            finished: false,
        })
    }

    #[test]
    fn the_peek_counts_a_line_end_once_as_the_reader_does() {
        let dir = std::env::temp_dir().join(format!("katana-peek-crlf-test-{}-{}", std::process::id(), now()));
        std::fs::create_dir_all(&dir).unwrap();
        // a page saved with Windows line ends: the reader's DOM has one LF for each CR LF (and for a lone CR)
        let page = b"<html xmlns=\"http://www.w3.org/1999/xhtml\">\r\n<head><title>Two</title></head>\r\n<body>\r\n<p>First line,\r\nsecond line,\r\nand then the passage itself.</p>\r\n<p>Next one,\rafter a lone CR.</p>\r\n</body>\r\n</html>";
        let path = epub_of(&dir, "crlf.epub", page);
        // "First line,\nsecond line,\nand then the passage itself.": the passage is 25..53
        let p = peek_of(&path, "epubcfi(/6/4!/4/2,/1:25,/1:53)", "and then the passage itself.", Some(0.2), 0.9);
        assert_eq!(p.para, "First line, second line, and then the passage itself.");
        assert_eq!(p.mark, [25, 53]);
        // "Next one,\rafter a lone CR.": "after" is 10..15
        let q = peek_of(&path, "epubcfi(/6/4!/4/4,/1:10,/1:15)", "after", Some(0.2), 0.9);
        assert_eq!((q.para.as_str(), q.mark), ("Next one, after a lone CR.", [10, 15]));
    }

    #[test]
    fn a_card_with_no_fraction_is_placed_by_the_book_itself() {
        let dir = std::env::temp_dir().join(format!("katana-peek-place-test-{}-{}", std::process::id(), now()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = epub(&dir);
        // the oyster sits in the second (and bigger) page, about two thirds into the book by size
        let cfi = "epubcfi(/6/4!/4/6,/3:47,/3:68)";
        let early = peek_of(&path, cfi, "solitary as an oyster", None, 0.3);
        assert!(early.hidden && early.after.is_none());
        let past = peek_of(&path, cfi, "solitary as an oyster", None, 0.95);
        assert!(!past.hidden);
        assert_eq!(past.after.as_deref(), Some("The cold within him froze his old features.\n\nExternal heat & cold had little influence on Scrooge."));
        // the words alone (no CFI) on the cover page: early in the book
        let cover = peek_of(&path, "", "Cover.", None, 0.3);
        assert!(!cover.hidden);
        // a card's own fraction still wins when it has one
        assert!(peek_of(&path, cfi, "solitary as an oyster", Some(0.5), 0.3).hidden);
        assert!(!peek_of(&path, cfi, "solitary as an oyster", Some(0.1), 0.3).hidden);
    }

    #[test]
    fn the_peek_finds_the_paragraph_by_the_cfi_and_by_the_words() {
        let dir = std::env::temp_dir().join(format!("katana-peek-test-{}-{}", std::process::id(), now()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = epub(&dir);
        // body = /4; its elements: h2 /2, p /4, p /6 (the oyster), p /8, p /10. In p /6: text /1, <i> /2, text /3
        // offsets count the page's own text, its line breaks and indents too
        let cfi = "epubcfi(/6/4!/4/6,/3:47,/3:68)";
        let (item, s, e) = parse_cfi(cfi).unwrap();
        assert_eq!((item, s.len(), e.len()), (1, 3, 3));
        let ask = |cfi: &str, text: &str, hl: f64, book: f64| PeekAsk {
            note: Note {
                id: 1,
                uuid: "u".into(),
                book_id: 1,
                book_title: None,
                book_author: None,
                kind: "hl".into(),
                tags: vec![],
                text: text.into(),
                note: None,
                chapter: Some("Stave One".into()),
                page: Some("3".into()),
                fraction: Some(hl),
                cfi: cfi.into(),
                color: "yellow".into(),
                style: "highlight".into(),
                created_at: 0,
                updated_at: 0,
                review_at: None,
                review_out: false,
            },
            path: path.to_string_lossy().to_string(),
            format: "epub".into(),
            book_fraction: Some(book),
            finished: false,
        };
        let p = peek(&ask(cfi, "solitary as an oyster", 0.2, 0.6));
        let para = "Oh! But he was a tight-fisted hand at the grindstone, Scrooge! Hard and sharp as flint, and solitary as an oyster.";
        assert_eq!(p.para, para);
        let marked: String = String::from_utf16_lossy(&p.para.encode_utf16().collect::<Vec<_>>()[p.mark[0]..p.mark[1]]);
        assert_eq!(marked, "solitary as an oyster");
        assert_eq!(p.before, "Stave One\n\nMarley was dead: to begin with.");
        assert_eq!(p.after.as_deref(), Some("The cold within him froze his old features.\n\nExternal heat & cold had little influence on Scrooge."));
        assert!(!p.hidden);
        // at or past his place: nothing after the passage
        let h = peek(&ask(cfi, "solitary as an oyster", 0.6, 0.6));
        assert!(h.hidden && h.after.is_none());
        assert_eq!(h.para, para.trim_end_matches('.'));
        // a CFI that doesn't land: the words find it
        let w = peek(&ask("epubcfi(/6/4!/4/99,/1:0,/1:5)", "External heat & cold", 0.1, 0.6));
        assert_eq!(w.para, "External heat & cold had little influence on Scrooge.");
        assert_eq!(w.mark, [0, 20]);
        // no CFI at all, the words in another page
        let x = peek(&ask("", "Cover.", 0.0, 0.6));
        assert_eq!((x.para.as_str(), x.mark), ("Cover.", [0, 6]));
        // not an EPUB: the passage alone
        let mut pdf = ask("page:3", "some  words", 0.1, 0.6);
        pdf.format = "pdf".into();
        let q = peek(&pdf);
        assert_eq!((q.before.as_str(), q.para.as_str(), q.mark, q.after.as_deref()), ("", "some words", [0, 10], Some("")));
    }
}
