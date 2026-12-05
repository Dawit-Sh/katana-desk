//! Home (2026-12-05): the start page's figures, for the Desk (`home_dashboard`) and for a paired phone
//! (`GET /katana-sync/v1/dashboard`), one struct for both. The contract is in
//! `Documents\OS\active\katana\dashboard-build.md` and `api.md`.
//!
//! Where the numbers come from:
//! - reading time: `reading_days` (every day, this PC and paired devices together) and `reading_log` (per day,
//!   hour and book, with the pages turned here); a device's part is `device_time` (peer/time.rs), so this PC's
//!   part is the day's time less the device's.
//! - sittings: this PC's own in `pc_sessions` (made from the reader's 15-second ticks: a tick that starts
//!   within 5 minutes of the book's last sitting carries it on, else a new one starts), a device's are its
//!   sessions in `device_time`.
//! - where a book stood at the end of each day: `book_day` (a place saved here, a device's session or place
//!   landing here).
//! - which books are being read, set aside or finished: the same rules as Local's band (dashboard.rs,
//!   lib/dashboard.ts).

use crate::dashboard;
use chrono::{Datelike, Duration, Local, NaiveDate, TimeZone};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use std::collections::{BTreeMap, HashMap, HashSet};

/// Schema 14: this PC's sittings and where each book stood at each day's end. Additive only. The days are
/// started from what the library already knows: each book's place on the day it was last read here.
pub const SCHEMA_V14: &str = "
CREATE TABLE IF NOT EXISTS pc_sessions (
    id INTEGER PRIMARY KEY,
    book_id INTEGER NOT NULL,
    start_at INTEGER NOT NULL,
    end_at INTEGER NOT NULL,
    seconds INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS pc_sessions_book ON pc_sessions(book_id, end_at);
CREATE INDEX IF NOT EXISTS pc_sessions_start ON pc_sessions(start_at);
CREATE TABLE IF NOT EXISTS book_day (
    day TEXT NOT NULL,
    book_id INTEGER NOT NULL,
    fraction REAL NOT NULL,
    at INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (day, book_id)
);
CREATE INDEX IF NOT EXISTS book_day_book ON book_day(book_id, day);
INSERT OR IGNORE INTO book_day (day, book_id, fraction, at)
    SELECT date(COALESCE(place_at, opened_at) / 1000, 'unixepoch', 'localtime'), id, MIN(MAX(fraction, 0.0), 1.0),
           COALESCE(place_at, opened_at)
    FROM books WHERE fraction > 0 AND COALESCE(place_at, opened_at) > 0;
";

/// A tick that starts this soon after a book's last sitting ended carries that sitting on.
pub const SITTING_GAP_MS: i64 = 5 * 60 * 1000;

/// One reading tick of `seconds` in a book here, ending `now`: carries the book's last sitting on, or starts one.
pub fn add_sitting(conn: &Connection, book_id: i64, seconds: i64, now: i64) -> rusqlite::Result<()> {
    if seconds <= 0 {
        return Ok(());
    }
    let start = now - seconds * 1000;
    let last: Option<(i64, i64)> = conn
        .query_row("SELECT id, end_at FROM pc_sessions WHERE book_id = ?1 ORDER BY end_at DESC LIMIT 1", [book_id], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })
        .optional()?;
    match last {
        Some((id, end)) if start - end <= SITTING_GAP_MS => {
            conn.execute(
                "UPDATE pc_sessions SET end_at = MAX(end_at, ?2), seconds = seconds + ?3 WHERE id = ?1",
                params![id, now, seconds],
            )?;
        }
        _ => {
            let start = last.map_or(start, |(_, end)| start.max(end));
            conn.execute(
                "INSERT INTO pc_sessions (book_id, start_at, end_at, seconds) VALUES (?1, ?2, ?3, ?4)",
                params![book_id, start, now, seconds],
            )?;
        }
    }
    Ok(())
}

/// Where a book stands at `at` (a share 0..1): the day's end place is the newest one heard that day.
pub fn note_book_day(conn: &Connection, book_id: i64, fraction: f64, at: i64) -> rusqlite::Result<()> {
    if !fraction.is_finite() {
        return Ok(());
    }
    let day = key(local_date(at));
    conn.execute(
        "INSERT INTO book_day (day, book_id, fraction, at) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(day, book_id) DO UPDATE SET fraction = excluded.fraction, at = excluded.at WHERE excluded.at >= book_day.at",
        params![day, book_id, fraction.clamp(0.0, 1.0), at],
    )?;
    Ok(())
}

// ---------- the answer ----------

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Goal {
    pub minutes: i64,
    pub today_seconds: i64,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Streak {
    pub days: i64,
    pub best: i64,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Week {
    pub seconds: i64,
    pub pc_seconds: i64,
    pub device_seconds: i64,
    /// last week from its Monday to the same weekday as today (so the two compare fairly)
    pub last_week_seconds: i64,
    pub pages: i64,
    pub sittings: i64,
    pub avg_sitting_seconds: i64,
    /// Monday..Sunday of this week: [day, PC seconds, device seconds] (days to come are 0)
    pub days: Vec<(String, i64, i64)>,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TodayDetail {
    pub seconds: i64,
    pub pages: i64,
    pub first_at: Option<i64>,
    /// [start ms, end ms, "pc" | "device", book id (null: a device's book that isn't on this PC)], by start
    pub sittings: Vec<(i64, i64, String, Option<i64>)>,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Year {
    pub year: i32,
    /// this year's reading days (seconds > 0), oldest first
    pub days: Vec<(String, i64)>,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Continue {
    pub book_id: i64,
    pub title: String,
    pub author: Option<String>,
    pub format: String,
    /// bytes
    pub size: i64,
    pub fraction: Option<f64>,
    /// a PDF's, comic's or DjVu book's page (from 1); null for EPUB, MOBI...
    pub page: Option<i64>,
    /// its page count when the place tells it exactly (page / fraction is a whole number), else null
    pub pages: Option<i64>,
    pub last_device: String,
    pub last_at: Option<i64>,
    pub secs_left: Option<i64>,
    /// where the book stood when the 14 days of `bookDays` began (its last day's end before them; 0 when it was
    /// first read inside them); null when that isn't known
    pub start_fraction: Option<f64>,
}

/// A book in a list (reading, recent, almost done, up next).
#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    pub book_id: i64,
    pub title: String,
    pub author: Option<String>,
    pub format: String,
    pub fraction: Option<f64>,
    pub opened_at: Option<i64>,
    pub last_device: String,
    pub secs_left: Option<i64>,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Top {
    pub book_id: i64,
    pub title: String,
    pub seconds: i64,
}

/// A newly added book: a list item plus when it came in and its size.
#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Added {
    #[serde(flatten)]
    pub item: Item,
    pub added_at: i64,
    /// bytes
    pub size: i64,
}

/// The last 30 days, or this year so far (the week's figures are in `week`).
#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Period {
    pub seconds: i64,
    /// pages turned on this PC
    pub pages: i64,
    pub finished: i64,
    /// against the span before (the 30 days before; last year from 1 January to the same date), as a share:
    /// 0.11 = +11%, -0.05 = -5%; null when nothing was read then
    pub change: Option<f64>,
    /// most read in the span (PC + device), at most 5
    pub top_books: Vec<Top>,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Periods {
    pub month: Period,
    pub year: Period,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Finished {
    pub year: i64,
    pub month: i64,
    pub week: i64,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LibraryStats {
    pub books: i64,
    pub bytes: i64,
    pub authors: i64,
    pub gone: i64,
    /// [format in capitals, books, bytes], most bytes first
    pub formats: Vec<(String, i64, i64)>,
    /// the pie's Books side: ["Fiction" | "Non-fiction" | "Comics" | "Unsorted", books, bytes], most books first
    pub kinds: Vec<(String, i64, i64)>,
    /// books not sorted into a kind yet (counted as Unsorted until the background sort reaches them)
    pub kinds_pending: i64,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Kept {
    pub highlights: i64,
    pub words: i64,
    pub notes: i64,
    /// the 3 newest things he kept: his own notes (their text only) and words ("word · meaning")
    pub latest: Vec<KeptItem>,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct KeptItem {
    /// "note" or "word"
    #[serde(rename = "type")]
    pub kind_of: String,
    pub id: i64,
    /// a note's kind (idea, q, ...); "word" for a word
    pub kind: String,
    pub text: String,
    pub book_id: Option<i64>,
    pub chapter: Option<String>,
    #[serde(skip)]
    pub at: i64,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Device {
    /// this PC's desk id, or a phone's device id
    pub id: String,
    pub name: String,
    /// "pc" or "phone"
    pub kind: String,
    pub last_seen_at: Option<i64>,
    pub online: bool,
}

/// A phone seen this recently is online.
pub const ONLINE_MS: i64 = 5 * 60 * 1000;

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Home {
    pub at: i64,
    pub today: String,
    pub goal: Goal,
    pub streak: Streak,
    pub week: Week,
    pub today_detail: TodayDetail,
    pub year: Year,
    /// January..December of this year
    pub months: Vec<i64>,
    /// 0..23, this year
    pub hours: Vec<i64>,
    /// Monday..Sunday, this year
    pub weekdays: Vec<i64>,
    #[serde(rename = "continue")]
    pub continue_reading: Option<Continue>,
    /// the "continue" book's last 14 days, oldest first: [day, PC seconds, device seconds, sittings, share at the day's end]
    pub book_days: Vec<(String, i64, i64, i64, Option<f64>)>,
    pub reading: Vec<Item>,
    pub recent: Vec<Item>,
    pub almost_done: Vec<Item>,
    pub up_next: Vec<Item>,
    pub top_week: Vec<Top>,
    pub finished: Finished,
    pub library: LibraryStats,
    pub kept: Kept,
    /// last week's Monday to this week's Sunday: [day, 24 x seconds by hour] (days to come are all 0)
    pub two_week_hours: Vec<(String, Vec<i64>)>,
    /// the last 7 days, oldest first: [day, its sittings by start (as `todayDetail.sittings`)]
    pub week_sittings: Vec<(String, Vec<(i64, i64, String, Option<i64>)>)>,
    /// the last 30 days, oldest first: [day, PC seconds, device seconds, pages, sittings]
    pub recent_days: Vec<(String, i64, i64, i64, i64)>,
    pub periods: Periods,
    /// the Local folder's path ("D:\Books"); several folders: their paths joined by ", "; null when none
    pub library_path: Option<String>,
    /// the 8 books added last, newest first: a folder's first fill (its first day) and files that only moved
    /// (a gone file with the same title and size) don't count
    pub recently_added: Vec<Added>,
    /// this PC first, then each paired phone
    pub devices: Vec<Device>,
    /// the last 7 days ending today, oldest first: [day, seconds] (for the goal's week)
    pub goal_days: Vec<(String, i64)>,
}

// ---------- days ----------

fn local_date(ms: i64) -> NaiveDate {
    Local.timestamp_millis_opt(ms).earliest().map_or_else(|| Local::now().date_naive(), |t| t.date_naive())
}

fn day_ms(d: NaiveDate) -> i64 {
    d.and_hms_opt(0, 0, 0)
        .and_then(|t| Local.from_local_datetime(&t).earliest())
        .map_or(0, |t| t.timestamp_millis())
}

fn key(d: NaiveDate) -> String {
    d.format("%Y-%m-%d").to_string()
}

fn parse(day: &str) -> Option<NaiveDate> {
    NaiveDate::parse_from_str(day, "%Y-%m-%d").ok()
}

/// A share with at most four decimals (a percentage with two), not 0.09009009009009009.
fn share(f: Option<f64>) -> Option<f64> {
    f.filter(|x| x.is_finite()).map(|x| (x.clamp(0.0, 1.0) * 10_000.0).round() / 10_000.0)
}

/// The days read in a row up to today (or yesterday, when today isn't read yet), and the longest run ever.
pub fn streak(days: &BTreeMap<String, i64>, today: NaiveDate) -> Streak {
    let read = |d: NaiveDate| days.get(&key(d)).copied().unwrap_or(0) > 0;
    let mut d = if read(today) { today } else { today - Duration::days(1) };
    let mut now = 0;
    while read(d) {
        now += 1;
        d -= Duration::days(1);
    }
    let (mut best, mut run, mut prev): (i64, i64, Option<NaiveDate>) = (0, 0, None);
    for (k, s) in days {
        let Some(x) = parse(k).filter(|_| *s > 0) else { continue };
        run = if prev.map_or(false, |p| x - p == Duration::days(1)) { run + 1 } else { 1 };
        best = best.max(run);
        prev = Some(x);
    }
    Streak { days: now, best: best.max(now) }
}

/// A paged book's place: its page, and its page count when page / fraction is a whole number (the page reader
/// saves page n of N as n / N; a phone's rounded percentage usually isn't exact, and then the count is unknown).
pub fn page_of(format: &str, location: Option<&str>, fraction: Option<f64>) -> (Option<i64>, Option<i64>) {
    if !matches!(format, "pdf" | "djvu") && !crate::meta::is_comic(format) {
        return (None, None);
    }
    let page = location.and_then(|l| l.trim().parse::<i64>().ok()).filter(|p| *p >= 1);
    let pages = match (page, fraction) {
        (Some(p), Some(f)) if f > 0.0 && f <= 1.0 => {
            let n = p as f64 / f;
            ((n - n.round()).abs() < 0.05 && n.round() >= p as f64).then_some(n.round() as i64)
        }
        _ => None,
    };
    (page, pages)
}

// ---------- books ----------

const BOOK_SQL: &str = "SELECT b.id, b.title, b.author, b.format, b.fraction, b.opened_at, b.location, b.size,
        COALESCE(p.seconds, 0), COALESCE(p.moved, 0),
        COALESCE(b.peer_synced_at IS NOT NULL AND b.place_at = b.peer_synced_at, 0), b.peer_place, b.finished_at, b.added_at
    FROM books b LEFT JOIN book_pace p ON p.book_id = b.id";

struct Row {
    id: i64,
    title: String,
    author: Option<String>,
    format: String,
    fraction: Option<f64>,
    opened_at: Option<i64>,
    location: Option<String>,
    size: i64,
    pace_seconds: i64,
    pace_moved: f64,
    from_device: bool,
    peer_place: Option<String>,
    finished_at: Option<i64>,
    added_at: i64,
}

fn row(r: &rusqlite::Row) -> rusqlite::Result<Row> {
    Ok(Row {
        id: r.get(0)?,
        title: r.get(1)?,
        author: r.get(2)?,
        format: r.get::<_, String>(3)?.to_ascii_lowercase(),
        fraction: r.get(4)?,
        opened_at: r.get(5)?,
        location: r.get(6)?,
        size: r.get(7)?,
        pace_seconds: r.get(8)?,
        pace_moved: r.get(9)?,
        from_device: r.get::<_, i64>(10)? != 0,
        peer_place: r.get(11)?,
        finished_at: r.get(12)?,
        added_at: r.get(13)?,
    })
}

impl Row {
    fn started(&self) -> bool {
        let f = self.fraction.unwrap_or(0.0);
        f > 0.004 && f < 0.995
    }
    fn finished(&self) -> bool {
        self.finished_at.is_some() || self.fraction.unwrap_or(0.0) >= 0.995
    }
    /// "pc", or the paired device the place came from (its name as it sent it, else the one heard from last)
    fn device(&self, last_device: &Option<String>) -> String {
        if !self.from_device {
            return "pc".into();
        }
        self.peer_place
            .as_deref()
            .and_then(|s| serde_json::from_str::<serde_json::Value>(s).ok())
            .and_then(|v| v.get("device").and_then(|d| d.as_str()).map(str::to_string))
            .filter(|n| !n.trim().is_empty())
            .or_else(|| last_device.clone())
            .unwrap_or_else(|| "phone".into())
    }
    fn secs_left(&self) -> Option<i64> {
        dashboard::seconds_left(self.fraction.unwrap_or(0.0), self.pace_seconds, self.pace_moved)
    }
    fn item(&self, last_device: &Option<String>) -> Item {
        Item {
            book_id: self.id,
            title: self.title.clone(),
            author: self.author.clone(),
            format: self.format.clone(),
            fraction: share(self.fraction),
            opened_at: self.opened_at,
            last_device: self.device(last_device),
            secs_left: self.secs_left(),
        }
    }
}

fn rows(conn: &Connection, tail: &str, p: &[&dyn rusqlite::ToSql]) -> rusqlite::Result<Vec<Row>> {
    let mut st = conn.prepare(&format!("{BOOK_SQL} {tail}"))?;
    let out = st.query_map(p, row)?.collect();
    out
}

/// The "Reading next" list (any case; the newest-changed when there are two), its books here that aren't
/// started or finished, in its order (newest added first), as Local's band shows it.
fn reading_next(conn: &Connection) -> rusqlite::Result<Vec<Row>> {
    let list: Option<i64> = conn
        .query_row("SELECT id FROM lists WHERE lower(trim(name)) = 'reading next' ORDER BY updated_at DESC LIMIT 1", [], |r| r.get(0))
        .optional()?;
    let Some(list) = list else { return Ok(vec![]) };
    let keys: Vec<String> = conn
        .prepare("SELECT book FROM list_books WHERE list_id = ?1 ORDER BY added_at DESC")?
        .query_map([list], |r| r.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    let mut out: Vec<Row> = vec![];
    for k in keys {
        let (kind, n) = k.split_once(':').unwrap_or(("", ""));
        let Ok(n) = n.parse::<i64>() else { continue };
        let found = match kind {
            "b" => rows(conn, "WHERE b.id = ?1 AND b.missing = 0", params![n])?,
            "g" => rows(conn, "WHERE b.grimmory_id = ?1 AND b.missing = 0 ORDER BY b.id LIMIT 1", params![n])?,
            _ => vec![],
        };
        for b in found {
            if !b.started() && !b.finished() && !out.iter().any(|o| o.id == b.id) {
                out.push(b);
            }
        }
    }
    Ok(out)
}

// ---------- the whole answer ----------

fn sum_map(conn: &Connection, sql: &str, p: &[&dyn rusqlite::ToSql]) -> rusqlite::Result<HashMap<String, i64>> {
    let mut st = conn.prepare(sql)?;
    let out = st.query_map(p, |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))?.collect();
    out
}

/// Everything Home shows, as it stands at `now` (ms).
pub fn home_dashboard(conn: &Connection, now: i64) -> rusqlite::Result<Home> {
    let today = local_date(now);
    let t = key(today);
    let monday = today - Duration::days(today.weekday().num_days_from_monday() as i64);
    let last_monday = monday - Duration::days(7);
    let year_start = NaiveDate::from_ymd_opt(today.year(), 1, 1).unwrap_or(today);
    let month_start = today.with_day(1).unwrap_or(today);
    let tomorrow_ms = day_ms(today + Duration::days(1));
    let fortnight = today - Duration::days(13);

    // every reading day, and the device's part of each
    let days: BTreeMap<String, i64> = conn
        .prepare("SELECT day, seconds FROM reading_days")?
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))?
        .collect::<rusqlite::Result<_>>()?;
    let dev_days = sum_map(conn, "SELECT day, COALESCE(SUM(seconds), 0) FROM device_time GROUP BY day", params![])?;
    let secs = |d: NaiveDate| days.get(&key(d)).copied().unwrap_or(0);
    let dev = |d: NaiveDate| dev_days.get(&key(d)).copied().unwrap_or(0);
    let pc = |d: NaiveDate| (secs(d) - dev(d)).max(0);

    let goal = crate::db::get_setting(conn, "reading.goal")?
        .and_then(|v| v.trim().parse::<i64>().ok())
        .filter(|g| (5..=600).contains(g))
        .unwrap_or(30);

    // sittings of the last 30 days (which covers this week): this PC's and the devices', each with its day
    let from30 = today - Duration::days(29);
    let mut all_sits: Vec<(String, (i64, i64, String, Option<i64>, i64))> = vec![];
    let mut st = conn.prepare("SELECT start_at, end_at, book_id, seconds FROM pc_sessions WHERE start_at >= ?1 AND start_at < ?2")?;
    for r in st.query_map([day_ms(from30), tomorrow_ms], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?, r.get::<_, Option<i64>>(2)?, r.get::<_, i64>(3)?)))? {
        let (a, b, book, s) = r?;
        all_sits.push((key(local_date(a)), (a, b, "pc".to_string(), book, s)));
    }
    let mut st = conn.prepare(
        "SELECT day, start_at, end_at, book_id, seconds FROM device_time WHERE day >= ?1 AND day <= ?2 AND seconds > 0",
    )?;
    for r in st.query_map([key(from30), t.clone()], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?, r.get::<_, i64>(2)?, r.get::<_, Option<i64>>(3)?, r.get::<_, i64>(4)?))
    })? {
        let (d, a, b, book, s) = r?;
        all_sits.push((d, (a, b.min(now).max(a), "device".to_string(), book, s)));
    }
    all_sits.sort_by_key(|(_, s)| (s.0, s.1));
    // this week's (since Monday)
    let mk = key(monday);
    let sittings: Vec<(i64, i64, String, Option<i64>, i64)> = all_sits.iter().filter(|(d, _)| *d >= mk).map(|(_, s)| s.clone()).collect();

    let pages_by_day = sum_map(conn, "SELECT day, COALESCE(SUM(pages), 0) FROM reading_log WHERE day >= ?1 GROUP BY day", params![key(from30)])?;
    let week_days: Vec<NaiveDate> = (0..7).map(|i| monday + Duration::days(i)).collect();
    let past: Vec<NaiveDate> = week_days.iter().copied().filter(|d| *d <= today).collect();
    let week_secs: i64 = past.iter().map(|d| secs(*d)).sum();
    let week_dev: i64 = past.iter().map(|d| dev(*d)).sum();
    let elapsed = (today - monday).num_days();
    let last_week_secs: i64 = (0..=elapsed).map(|i| secs(last_monday + Duration::days(i))).sum();
    let sit_secs: i64 = sittings.iter().map(|s| s.4).sum();
    let week = Week {
        seconds: week_secs,
        pc_seconds: (week_secs - week_dev).max(0),
        device_seconds: week_dev,
        last_week_seconds: last_week_secs,
        pages: pages_by_day.iter().filter(|(d, _)| **d >= mk).map(|(_, p)| p).sum(),
        sittings: sittings.len() as i64,
        avg_sitting_seconds: if sittings.is_empty() { 0 } else { sit_secs / sittings.len() as i64 },
        days: week_days.iter().map(|d| if *d <= today { (key(*d), pc(*d), dev(*d)) } else { (key(*d), 0, 0) }).collect(),
    };

    let today_ms = day_ms(today);
    let today_sits: Vec<(i64, i64, String, Option<i64>)> =
        sittings.iter().filter(|s| s.0 >= today_ms).map(|s| (s.0, s.1, s.2.clone(), s.3)).collect();
    let today_detail = TodayDetail {
        seconds: secs(today),
        pages: pages_by_day.get(&t).copied().unwrap_or(0),
        first_at: today_sits.first().map(|s| s.0),
        sittings: today_sits,
    };

    // this year: days, months, weekdays (reading_days) and hours (the hourly log, and devices' time for books not here)
    let ys = key(year_start);
    let mut months = vec![0i64; 12];
    let mut weekdays = vec![0i64; 7];
    let mut year_days = vec![];
    for (k, s) in days.range(ys.clone()..=t.clone()) {
        if *s <= 0 {
            continue;
        }
        if let Some(x) = parse(k) {
            months[x.month0() as usize] += s;
            weekdays[x.weekday().num_days_from_monday() as usize] += s;
            year_days.push((k.clone(), *s));
        }
    }
    let mut hours = vec![0i64; 24];
    for sql in [
        "SELECT hour, SUM(seconds) FROM reading_log WHERE day >= ?1 AND day <= ?2 GROUP BY hour",
        "SELECT hour, SUM(seconds) FROM device_time WHERE book_id IS NULL AND day >= ?1 AND day <= ?2 GROUP BY hour",
    ] {
        let mut st = conn.prepare(sql)?;
        for r in st.query_map([&ys, &t], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)))? {
            let (h, s) = r?;
            if (0..24).contains(&h) {
                hours[h as usize] += s;
            }
        }
    }

    // the books: being read (as Local's band: started, not finished, not set aside or given up), recent, up next
    let last_device: Option<String> = conn
        .query_row("SELECT name FROM peer_devices ORDER BY COALESCE(seen_at, paired_at) DESC LIMIT 1", [], |r| r.get(0))
        .optional()?;
    let aside: HashSet<i64> = dashboard::aside_ids(conn)?.into_iter().collect();
    let reading_rows: Vec<Row> = rows(
        conn,
        "WHERE b.missing = 0 AND b.fraction > 0.004 AND b.fraction < 0.995 AND b.finished_at IS NULL
         ORDER BY b.opened_at DESC, b.id DESC",
        params![],
    )?
    .into_iter()
    .filter(|b| !aside.contains(&b.id))
    .collect();
    let reading: Vec<Item> = reading_rows.iter().map(|b| b.item(&last_device)).collect();
    let mut almost: Vec<&Row> = reading_rows.iter().filter(|b| b.fraction.unwrap_or(0.0) >= 0.8).collect();
    almost.sort_by(|a, b| b.fraction.unwrap_or(0.0).total_cmp(&a.fraction.unwrap_or(0.0)).then(b.opened_at.cmp(&a.opened_at)));
    let almost_done: Vec<Item> = almost.iter().take(6).map(|b| b.item(&last_device)).collect();
    let recent: Vec<Item> = rows(conn, "WHERE b.missing = 0 AND b.opened_at IS NOT NULL ORDER BY b.opened_at DESC, b.id DESC LIMIT 8", params![])?
        .iter()
        .map(|b| b.item(&last_device))
        .collect();
    let up_next: Vec<Item> = reading_next(conn)?.iter().take(6).map(|b| b.item(&last_device)).collect();

    // the book to go on with, and its last 14 days
    let (continue_reading, book_days) = match reading_rows.first() {
        None => (None, vec![]),
        Some(b) => {
            let (page, pages) = page_of(&b.format, b.location.as_deref(), b.fraction);
            let from = key(fortnight);
            // where it stood when the 14 days began: its last day's end before them, else 0 when it was first
            // read inside them or came into the library inside them (not a file that only moved), else unknown
            let before: Option<f64> = conn
                .query_row("SELECT fraction FROM book_day WHERE book_id = ?1 AND day < ?2 ORDER BY day DESC LIMIT 1", params![b.id, from], |r| r.get(0))
                .optional()?;
            let start_fraction = match before {
                Some(f) => share(Some(f)),
                None => {
                    let first: Option<String> = conn.query_row(
                        "SELECT MIN(day) FROM (SELECT day FROM reading_log WHERE book_id = ?1 UNION ALL SELECT day FROM device_time WHERE book_id = ?1 AND seconds > 0)",
                        [b.id],
                        |r| r.get(0),
                    )?;
                    match first {
                        Some(d) => (d >= from).then_some(0.0),
                        None => {
                            let moved: bool = conn
                                .query_row("SELECT 1 FROM books WHERE missing <> 0 AND title = ?1 AND size = ?2 LIMIT 1", params![b.title, b.size], |_| Ok(true))
                                .optional()?
                                .unwrap_or(false);
                            (b.added_at >= day_ms(fortnight) && !moved).then_some(0.0)
                        }
                    }
                }
            };
            let c = Continue {
                book_id: b.id,
                title: b.title.clone(),
                author: b.author.clone(),
                format: b.format.clone(),
                size: b.size,
                fraction: share(b.fraction),
                page,
                pages,
                last_device: b.device(&last_device),
                last_at: b.opened_at,
                secs_left: b.secs_left(),
                start_fraction,
            };
            let logged = sum_map(conn, "SELECT day, SUM(seconds) FROM reading_log WHERE book_id = ?1 AND day >= ?2 GROUP BY day", params![b.id, from])?;
            let mut on_device: HashMap<String, (i64, i64)> = HashMap::new();
            let mut st = conn.prepare(
                "SELECT day, SUM(seconds), SUM(seconds > 0) FROM device_time WHERE book_id = ?1 AND day >= ?2 GROUP BY day",
            )?;
            for r in st.query_map(params![b.id, from], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?, r.get::<_, i64>(2)?)))? {
                let (d, s, n) = r?;
                on_device.insert(d, (s, n));
            }
            let mut pc_sits: HashMap<String, i64> = HashMap::new();
            let mut st = conn.prepare("SELECT start_at FROM pc_sessions WHERE book_id = ?1 AND start_at >= ?2 AND start_at < ?3")?;
            for r in st.query_map(params![b.id, day_ms(fortnight), tomorrow_ms], |r| r.get::<_, i64>(0))? {
                *pc_sits.entry(key(local_date(r?))).or_default() += 1;
            }
            let mut ends: HashMap<String, f64> = HashMap::new();
            let mut st = conn.prepare("SELECT day, fraction FROM book_day WHERE book_id = ?1 AND day >= ?2 AND day <= ?3")?;
            for r in st.query_map(params![b.id, from, t], |r| Ok((r.get::<_, String>(0)?, r.get::<_, f64>(1)?)))? {
                let (d, f) = r?;
                ends.insert(d, f);
            }
            let bd: Vec<(String, i64, i64, i64, Option<f64>)> = (0..14)
                .map(|i| {
                    let k = key(fortnight + Duration::days(i));
                    let (ds, dn) = on_device.get(&k).copied().unwrap_or((0, 0));
                    let all = logged.get(&k).copied().unwrap_or(0);
                    let sits = pc_sits.get(&k).copied().unwrap_or(0) + dn;
                    let end = share(ends.get(&k).copied());
                    (k, (all - ds).max(0), ds, sits, end)
                })
                .collect();
            (Some(c), bd)
        }
    };

    let top = |from: NaiveDate, to: NaiveDate| -> rusqlite::Result<Vec<Top>> {
        let mut st = conn.prepare_cached(
            "SELECT l.book_id, b.title, SUM(l.seconds) AS s FROM reading_log l JOIN books b ON b.id = l.book_id
             WHERE l.day >= ?1 AND l.day <= ?2 GROUP BY l.book_id HAVING s > 0 ORDER BY s DESC, l.book_id LIMIT 5",
        )?;
        let out = st.query_map([key(from), key(to)], |r| Ok(Top { book_id: r.get(0)?, title: r.get(1)?, seconds: r.get(2)? }))?.collect();
        out
    };
    let top_week = top(monday, today)?;

    let finished_since = |from: NaiveDate| -> rusqlite::Result<i64> {
        conn.query_row("SELECT COUNT(*) FROM books WHERE finished_at >= ?1 AND finished_at < ?2", [day_ms(from), tomorrow_ms], |r| r.get(0))
    };
    let finished = Finished { year: finished_since(year_start)?, month: finished_since(month_start)?, week: finished_since(monday)? };

    let (books, bytes, authors): (i64, i64, i64) = conn.query_row(
        "SELECT COUNT(*), COALESCE(SUM(size), 0),
                COUNT(DISTINCT CASE WHEN trim(COALESCE(author, '')) <> '' THEN lower(trim(author)) END)
         FROM books WHERE missing = 0 AND path <> ''",
        [],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
    )?;
    let gone: i64 = conn.query_row("SELECT COUNT(*) FROM books WHERE missing <> 0 AND path <> ''", [], |r| r.get(0))?;
    let formats: Vec<(String, i64, i64)> = conn
        .prepare(
            "SELECT upper(format), COUNT(*), COALESCE(SUM(size), 0) AS bytes FROM books WHERE missing = 0 AND path <> ''
             GROUP BY upper(format) ORDER BY bytes DESC, 2 DESC, 1",
        )?
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
        .collect::<rusqlite::Result<_>>()?;

    let kinds_pie = crate::kinds::pie(conn)?;

    // kept this month: highlights, words, notes (on highlights and bookmarks)
    let m = day_ms(month_start);
    let count = |sql: &str| -> rusqlite::Result<i64> { conn.query_row(sql, [m], |r| r.get(0)) };
    let kept = Kept {
        highlights: count("SELECT COUNT(*) FROM highlights WHERE deleted_at IS NULL AND created_at >= ?1")?,
        words: count("SELECT COUNT(*) FROM words WHERE created_at >= ?1")?,
        notes: count("SELECT COUNT(*) FROM highlights WHERE deleted_at IS NULL AND created_at >= ?1 AND trim(COALESCE(note, '')) <> ''")?
            + count("SELECT COUNT(*) FROM bookmarks WHERE deleted_at IS NULL AND created_at >= ?1 AND trim(COALESCE(note, '')) <> ''")?,
        latest: kept_latest(conn)?,
    };

    // the two weeks of the "when you read" grid: [day, 24 hours], the 14 days ending today (the hourly log, and
    // devices' time for books not here); the Desk lays them out Monday to Sunday, the phone as they come
    let grid_from = fortnight;
    let grid_to = today;
    let mut grid: BTreeMap<String, Vec<i64>> = (0..14).map(|i| (key(grid_from + Duration::days(i)), vec![0i64; 24])).collect();
    for sql in [
        "SELECT day, hour, SUM(seconds) FROM reading_log WHERE day >= ?1 AND day <= ?2 GROUP BY day, hour",
        "SELECT day, hour, SUM(seconds) FROM device_time WHERE book_id IS NULL AND day >= ?1 AND day <= ?2 GROUP BY day, hour",
    ] {
        let mut st = conn.prepare(sql)?;
        for r in st.query_map([key(grid_from), key(grid_to)], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?, r.get::<_, i64>(2)?)))? {
            let (d, h, s) = r?;
            if let (Some(row), true) = (grid.get_mut(&d), (0..24).contains(&h)) {
                row[h as usize] += s;
            }
        }
    }
    let two_week_hours: Vec<(String, Vec<i64>)> = grid.into_iter().collect();

    // the last 7 days' sittings, and the last 30 days day by day
    let strip = |s: &(i64, i64, String, Option<i64>, i64)| (s.0, s.1, s.2.clone(), s.3);
    let week_sittings: Vec<(String, Vec<(i64, i64, String, Option<i64>)>)> = (0..7)
        .map(|i| {
            let k = key(today - Duration::days(6 - i));
            let list = all_sits.iter().filter(|(d, _)| *d == k).map(|(_, s)| strip(s)).collect();
            (k, list)
        })
        .collect();
    let mut sits_by_day: HashMap<&str, i64> = HashMap::new();
    for (d, _) in &all_sits {
        *sits_by_day.entry(d.as_str()).or_default() += 1;
    }
    let recent_days: Vec<(String, i64, i64, i64, i64)> = (0..30)
        .map(|i| {
            let d = from30 + Duration::days(i);
            let k = key(d);
            let p = pages_by_day.get(&k).copied().unwrap_or(0);
            let n = sits_by_day.get(k.as_str()).copied().unwrap_or(0);
            (k, pc(d), dev(d), p, n)
        })
        .collect();

    // the last 30 days and this year so far, each against the span before it
    let span = |from: NaiveDate, to: NaiveDate| -> i64 { days.range(key(from)..=key(to)).map(|(_, s)| (*s).max(0)).sum() };
    // the change in percent, one decimal (11.2 = +11.2%)
    let change = |now_s: i64, before: i64| -> Option<f64> {
        (before > 0).then(|| (((now_s - before) as f64 / before as f64) * 1000.0).round() / 10.0)
    };
    let pages_since = |from: NaiveDate| -> rusqlite::Result<i64> {
        conn.query_row("SELECT COALESCE(SUM(pages), 0) FROM reading_log WHERE day >= ?1 AND day <= ?2", [key(from), t.clone()], |r| r.get(0))
    };
    let month_secs = span(from30, today);
    let ly_start = NaiveDate::from_ymd_opt(today.year() - 1, 1, 1).unwrap_or(year_start);
    let ly_same = NaiveDate::from_ymd_opt(today.year() - 1, today.month(), today.day())
        .or_else(|| NaiveDate::from_ymd_opt(today.year() - 1, today.month(), today.day() - 1))
        .unwrap_or(ly_start);
    let year_secs = span(year_start, today);
    let periods = Periods {
        month: Period {
            seconds: month_secs,
            pages: pages_since(from30)?,
            finished: finished_since(from30)?,
            change: change(month_secs, span(from30 - Duration::days(30), from30 - Duration::days(1))),
            top_books: top(from30, today)?,
        },
        year: Period {
            seconds: year_secs,
            pages: pages_since(year_start)?,
            finished: finished.year,
            change: change(year_secs, span(ly_start, ly_same)),
            top_books: top(year_start, today)?,
        },
    };

    // the Local folders, for "What fills D:\Books"
    let folder_paths: Vec<String> = crate::db::folders(conn)?.into_iter().map(|f| f.path).collect();
    let library_path = (!folder_paths.is_empty()).then(|| folder_paths.join(" + "));

    // newly added: not a folder's first fill (its first day), not a file that only moved
    let moved_from: HashSet<(String, i64)> = conn
        .prepare("SELECT title, size FROM books WHERE missing <> 0")?
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))?
        .collect::<rusqlite::Result<_>>()?;
    let recently_added: Vec<Added> = rows(
        conn,
        "LEFT JOIN folders f ON f.id = b.folder_id
         WHERE b.missing = 0 AND (f.id IS NULL OR b.added_at > f.added_at + 86400000)
         ORDER BY b.added_at DESC, b.id DESC LIMIT 400",
        params![],
    )?
    .into_iter()
    .filter(|b| !moved_from.contains(&(b.title.clone(), b.size)))
    .take(8)
    .map(|b| Added { item: b.item(&last_device), added_at: b.added_at, size: b.size })
    .collect();

    Ok(Home {
        at: now,
        today: t,
        goal: Goal { minutes: goal, today_seconds: secs(today) },
        streak: streak(&days, today),
        week,
        today_detail,
        year: Year { year: today.year(), days: year_days },
        months,
        hours,
        weekdays,
        continue_reading,
        book_days,
        reading,
        recent,
        almost_done,
        up_next,
        top_week,
        finished,
        library: LibraryStats { books, bytes, authors, gone, formats, kinds: kinds_pie.0, kinds_pending: kinds_pie.1 },
        kept,
        two_week_hours,
        week_sittings,
        recent_days,
        periods,
        library_path,
        recently_added,
        devices: devices(conn, now)?,
        goal_days: (0..7).map(|i| { let d = today - Duration::days(6 - i); (key(d), secs(d)) }).collect(),
    })
}

/// His 3 newest notes (his words only: no passage) and words (with their meaning), newest first.
fn kept_latest(conn: &Connection) -> rusqlite::Result<Vec<KeptItem>> {
    let clip = |s: &str, n: usize| -> String {
        let one = s.split_whitespace().collect::<Vec<_>>().join(" ");
        if one.chars().count() > n {
            format!("{}…", one.chars().take(n).collect::<String>().trim_end())
        } else {
            one
        }
    };
    let mut out: Vec<KeptItem> = vec![];
    let mut st = conn.prepare(
        "SELECT id, kind, note, book_id, chapter, created_at FROM highlights
         WHERE deleted_at IS NULL AND trim(COALESCE(note, '')) <> '' ORDER BY created_at DESC, id DESC LIMIT 3",
    )?;
    for r in st.query_map([], |r| {
        Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, i64>(3)?, r.get::<_, Option<String>>(4)?, r.get::<_, i64>(5)?))
    })? {
        let (id, kind, note, book, chapter, at) = r?;
        out.push(KeptItem { kind_of: "note".into(), id, kind, text: clip(&note, 280), book_id: Some(book), chapter, at });
    }
    let mut st = conn.prepare("SELECT id, word, meaning, book_id, chapter, created_at FROM words ORDER BY created_at DESC, id DESC LIMIT 3")?;
    for r in st.query_map([], |r| {
        Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, Option<String>>(2)?, r.get::<_, Option<i64>>(3)?, r.get::<_, Option<String>>(4)?, r.get::<_, i64>(5)?))
    })? {
        let (id, word, meaning, book, chapter, at) = r?;
        let text = match meaning.as_deref().map(str::trim).filter(|m| !m.is_empty()) {
            Some(m) => format!("{word} · {}", clip(m, 160)),
            None => word,
        };
        out.push(KeptItem { kind_of: "word".into(), id, kind: "word".into(), text, book_id: book, chapter, at });
    }
    out.sort_by(|a, b| b.at.cmp(&a.at).then(b.id.cmp(&a.id)));
    out.truncate(3);
    Ok(out)
}

/// This PC, then the phones paired with it (the ones seen last first).
fn devices(conn: &Connection, now: i64) -> rusqlite::Result<Vec<Device>> {
    let id = crate::db::get_setting(conn, "peer.deskId")?.filter(|s| !s.is_empty()).unwrap_or_else(|| "this-pc".into());
    let mut out = vec![Device { id, name: crate::peer::desk_name(), kind: "pc".into(), last_seen_at: Some(now), online: true }];
    let mut st = conn.prepare("SELECT device_id, name, seen_at FROM peer_devices ORDER BY COALESCE(seen_at, paired_at) DESC")?;
    for r in st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, Option<i64>>(2)?)))? {
        let (id, name, seen) = r?;
        out.push(Device { id, name, kind: "phone".into(), last_seen_at: seen, online: seen.is_some_and(|s| now - s < ONLINE_MS) });
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    fn db() -> Connection {
        static N: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
        let n = N.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        let dir = std::env::temp_dir().join(format!("katana-home-test-{}-{}-{n}", std::process::id(), crate::db::now()));
        std::fs::create_dir_all(&dir).unwrap();
        crate::db::Db::open(&dir.join("katana.db")).unwrap().0.into_inner().unwrap()
    }

    /// Local time on a day (tests read it in this PC's zone, as the app does).
    fn ms(day: &str, h: u32, m: u32, s: u32) -> i64 {
        let t = parse(day).unwrap().and_hms_opt(h, m, s).unwrap();
        Local.from_local_datetime(&t).earliest().unwrap().timestamp_millis()
    }

    fn book(c: &Connection, id: i64, title: &str, format: &str, size: i64, fraction: Option<f64>, opened_at: Option<i64>) {
        c.execute(
            "INSERT INTO books (id, path, format, title, author, size, added_at, fraction, opened_at, location)
             VALUES (?1, ?2, ?3, ?4, 'Writer', ?5, 1, ?6, ?7, NULL)",
            params![id, format!("D:/{id}.{format}"), format, title, size, fraction, opened_at],
        )
        .unwrap();
    }

    fn sessions(c: &Connection, book: i64) -> Vec<(i64, i64, i64)> {
        c.prepare("SELECT start_at, end_at, seconds FROM pc_sessions WHERE book_id = ?1 ORDER BY start_at")
            .unwrap()
            .query_map([book], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .unwrap()
            .map(|r| r.unwrap())
            .collect()
    }

    // a Friday, 8 pm
    const DAY: &str = "2026-11-20";

    #[test]
    fn ticks_make_sittings_and_a_gap_over_five_minutes_starts_a_new_one() {
        let c = db();
        let t0 = ms(DAY, 9, 0, 15);
        add_sitting(&c, 1, 15, t0).unwrap();
        add_sitting(&c, 1, 15, t0 + 15_000).unwrap();
        // the next tick starts 4 min 59 s after the sitting ended: the same sitting
        let t2 = t0 + 15_000 + 299_000 + 15_000;
        add_sitting(&c, 1, 15, t2).unwrap();
        assert_eq!(sessions(&c, 1), vec![(t0 - 15_000, t2, 45)]);
        // 5 min 1 s: a new one, starting where the tick did
        let t3 = t2 + 301_000 + 15_000;
        add_sitting(&c, 1, 15, t3).unwrap();
        assert_eq!(sessions(&c, 1), vec![(t0 - 15_000, t2, 45), (t3 - 15_000, t3, 15)]);
        // no time, or no book time: nothing
        add_sitting(&c, 1, 0, t3 + 15_000).unwrap();
        assert_eq!(sessions(&c, 1).len(), 2);
    }

    #[test]
    fn two_books_read_in_turn_each_keep_their_own_sitting() {
        let c = db();
        let t0 = ms(DAY, 9, 0, 0);
        for i in 0..4 {
            add_sitting(&c, if i % 2 == 0 { 1 } else { 2 }, 15, t0 + i * 15_000).unwrap();
        }
        assert_eq!(sessions(&c, 1), vec![(t0 - 15_000, t0 + 30_000, 30)]);
        assert_eq!(sessions(&c, 2), vec![(t0, t0 + 45_000, 30)]);
    }

    #[test]
    fn a_days_end_place_is_the_newest_heard_that_day() {
        let c = db();
        let f = |d: &str| -> Option<f64> {
            c.query_row("SELECT fraction FROM book_day WHERE book_id = 7 AND day = ?1", [d], |r| r.get(0)).optional().unwrap()
        };
        note_book_day(&c, 7, 0.20, ms(DAY, 9, 0, 0)).unwrap();
        note_book_day(&c, 7, 0.30, ms(DAY, 21, 0, 0)).unwrap();
        assert_eq!(f(DAY), Some(0.30));
        // a device's session that ended earlier that day lands later: the day's end stays
        note_book_day(&c, 7, 0.25, ms(DAY, 12, 0, 0)).unwrap();
        assert_eq!(f(DAY), Some(0.30));
        // the next day is its own; out-of-range shares are kept in 0..1; NaN is no place
        note_book_day(&c, 7, 1.7, ms("2026-11-21", 8, 0, 0)).unwrap();
        assert_eq!(f("2026-11-21"), Some(1.0));
        note_book_day(&c, 7, f64::NAN, ms("2026-11-22", 8, 0, 0)).unwrap();
        assert_eq!(f("2026-11-22"), None);
    }

    #[test]
    fn this_pcs_time_and_the_devices_are_told_apart() {
        let c = db();
        let now = ms(DAY, 20, 0, 0);
        book(&c, 1, "Here", "epub", 10, Some(0.3), Some(now - 3_600_000));
        book(&c, 2, "There", "epub", 10, Some(0.5), Some(now - 7_200_000));
        // this PC: 10 minutes of book 1 at 9 am (40 ticks), 5 pages
        let t0 = ms(DAY, 9, 0, 0);
        for i in 1..=40 {
            crate::db::add_reading(&c, DAY, 9, Some(1), 15, if i <= 5 { 1 } else { 0 }).unwrap();
            add_sitting(&c, 1, 15, t0 + i * 15_000).unwrap();
        }
        // the phone: 20 minutes of book 2 at 7 am, and 5 minutes of a book not on this PC on Monday
        assert!(crate::peer::time::count_device_session(&c, "dev", Some(2), ms(DAY, 7, 0, 0), ms(DAY, 7, 20, 0), 1200).unwrap());
        assert!(crate::peer::time::count_device_session(&c, "dev", None, ms("2026-11-16", 22, 0, 0), ms("2026-11-16", 22, 5, 0), 300).unwrap());
        // last week, Monday to Friday: 15 minutes on Wednesday, and Saturday (not counted against a Friday)
        crate::db::add_reading(&c, "2026-11-11", 21, Some(1), 900, 0).unwrap();
        crate::db::add_reading(&c, "2026-11-14", 21, Some(1), 600, 0).unwrap();

        let h = home_dashboard(&c, now).unwrap();
        assert_eq!(h.today, DAY);
        assert_eq!((h.week.seconds, h.week.pc_seconds, h.week.device_seconds), (600 + 1200 + 300, 600, 1500));
        assert_eq!(h.week.last_week_seconds, 900);
        assert_eq!(h.week.pages, 5);
        assert_eq!(h.week.sittings, 3);
        assert_eq!(h.week.avg_sitting_seconds, (600 + 1200 + 300) / 3);
        assert_eq!(h.week.days.len(), 7);
        assert_eq!(h.week.days[0], ("2026-11-16".into(), 0, 300));
        assert_eq!(h.week.days[4], (DAY.into(), 600, 1200));
        assert_eq!(h.week.days[6], ("2026-11-22".into(), 0, 0));
        assert_eq!((h.today_detail.seconds, h.today_detail.pages), (1800, 5));
        let kinds: Vec<(&str, Option<i64>)> = h.today_detail.sittings.iter().map(|s| (s.2.as_str(), s.3)).collect();
        assert_eq!(kinds, vec![("device", Some(2)), ("pc", Some(1))]);
        assert_eq!(h.today_detail.first_at, Some(ms(DAY, 7, 0, 0)));
        assert_eq!(h.today_detail.sittings[1], (t0, t0 + 600_000, "pc".into(), Some(1)));
        // the most read this week counts the device's time in a book too
        assert_eq!(h.top_week.iter().map(|x| (x.book_id, x.seconds)).collect::<Vec<_>>(), vec![(2, 1200), (1, 600)]);
        assert_eq!(h.goal, Goal { minutes: 30, today_seconds: 1800 });
        assert_eq!(h.hours[7], 1200);
        assert_eq!(h.hours[9], 600);
        assert_eq!(h.hours[22], 300);
        assert_eq!((h.weekdays[2], h.weekdays[4], h.weekdays[5]), (900, 1800, 600));
        assert_eq!(h.months[10], 600 + 1200 + 300 + 900 + 600);
        // book 1 (opened last) is the one to go on with; its days split the same way
        let cont = h.continue_reading.as_ref().unwrap();
        assert_eq!((cont.book_id, cont.last_device.as_str()), (1, "pc"));
        assert_eq!(h.book_days.len(), 14);
        assert_eq!(h.book_days[13], (DAY.into(), 600, 0, 1, None));
        assert_eq!(h.book_days[0].0, "2026-11-07");
    }

    #[test]
    fn a_streak_runs_to_today_or_yesterday_and_the_best_is_kept() {
        let mut d = BTreeMap::new();
        let today = parse(DAY).unwrap();
        for back in [1, 2, 5, 6, 7, 8, 9, 30] {
            d.insert(key(today - Duration::days(back)), 60);
        }
        d.insert(key(today - Duration::days(3)), 0);
        // today not read yet: yesterday's run still stands
        assert_eq!(streak(&d, today), Streak { days: 2, best: 5 });
        d.insert(key(today), 30);
        assert_eq!(streak(&d, today), Streak { days: 3, best: 5 });
        d.remove(&key(today - Duration::days(1)));
        assert_eq!(streak(&d, today), Streak { days: 1, best: 5 });
        assert_eq!(streak(&BTreeMap::new(), today), Streak { days: 0, best: 0 });
    }

    #[test]
    fn formats_go_biggest_first_and_gone_books_count_apart() {
        let c = db();
        book(&c, 1, "A", "cbz", 5_000, None, None);
        book(&c, 2, "B", "cbz", 3_000, None, None);
        for i in 3..10 {
            book(&c, i, "E", "epub", 100, None, None);
        }
        book(&c, 10, "P", "pdf", 1_000, None, None);
        book(&c, 11, "Gone", "cbr", 99_000, None, None);
        c.execute("UPDATE books SET missing = 1 WHERE id = 11", []).unwrap();
        c.execute("UPDATE books SET author = ' writer ' WHERE id = 3", []).unwrap();
        c.execute("UPDATE books SET author = 'Someone Else' WHERE id = 4", []).unwrap();
        c.execute("UPDATE books SET author = NULL WHERE id = 5", []).unwrap();
        let l = home_dashboard(&c, ms(DAY, 20, 0, 0)).unwrap().library;
        assert_eq!(l.formats, vec![("CBZ".into(), 2, 8_000), ("PDF".into(), 1, 1_000), ("EPUB".into(), 7, 700)]);
        assert_eq!((l.books, l.bytes, l.gone), (10, 9_700, 1));
        // "Writer" and " writer " are one author
        assert_eq!(l.authors, 2);
    }

    #[test]
    fn the_lists_follow_locals_band() {
        let c = db();
        let now = ms(DAY, 20, 0, 0);
        book(&c, 1, "Open", "epub", 10, Some(0.40), Some(now - 1000));
        book(&c, 2, "Nearly", "cbz", 10, Some(0.90), Some(now - 2000));
        book(&c, 3, "Aside", "epub", 10, Some(0.50), Some(now - 3000));
        book(&c, 4, "Done", "epub", 10, Some(1.0), Some(now - 500));
        book(&c, 5, "Read again", "epub", 10, Some(0.30), Some(now - 4000));
        book(&c, 6, "Not started", "epub", 10, Some(0.0), Some(now - 100));
        book(&c, 7, "Gone", "epub", 10, Some(0.6), Some(now - 50));
        book(&c, 8, "Next one", "pdf", 10, None, None);
        book(&c, 9, "From Grimmory", "epub", 10, None, None);
        c.execute("UPDATE books SET finished_at = 5 WHERE id = 5", []).unwrap();
        c.execute("UPDATE books SET missing = 1 WHERE id = 7", []).unwrap();
        c.execute("UPDATE books SET grimmory_id = 900 WHERE id = 9", []).unwrap();
        dashboard::set_aside(&c, 3, true, now).unwrap();
        c.execute("INSERT INTO lists (id, name, created_at, updated_at) VALUES (1, ' Reading Next ', 1, 1)", []).unwrap();
        for (k, at) in [("b:8", 10), ("g:900", 20), ("b:1", 30), ("b:4", 40), ("b:6", 50)] {
            c.execute("INSERT INTO list_books (list_id, book, added_at) VALUES (1, ?1, ?2)", params![k, at]).unwrap();
        }
        let h = home_dashboard(&c, now).unwrap();
        let ids = |v: &[Item]| v.iter().map(|b| b.book_id).collect::<Vec<_>>();
        assert_eq!(ids(&h.reading), vec![1, 2]);
        assert_eq!(ids(&h.almost_done), vec![2]);
        assert_eq!(h.continue_reading.as_ref().map(|c| c.book_id), Some(1));
        // newest added first, started and finished ones left out
        assert_eq!(ids(&h.up_next), vec![6, 9, 8]);
        assert_eq!(ids(&h.recent), vec![6, 4, 1, 2, 3, 5]);
        assert_eq!(h.reading[0].fraction, Some(0.4));
    }

    #[test]
    fn a_paged_books_count_comes_only_from_an_exact_place() {
        assert_eq!(page_of("cbz", Some("20"), Some(20.0 / 222.0)), (Some(20), Some(222)));
        assert_eq!(page_of("pdf", Some("8"), Some(8.0 / 239.0)), (Some(8), Some(239)));
        // a phone's rounded percentage (9 of 164 sent as 5.49%): the page, but not a made-up count
        assert_eq!(page_of("cbz", Some("9"), Some(0.0549)), (Some(9), None));
        assert_eq!(page_of("epub", Some("epubcfi(/6/4)"), Some(0.2)), (None, None));
        assert_eq!(page_of("djvu", None, Some(0.2)), (None, None));
    }

    #[test]
    fn a_place_from_the_phone_names_the_phone() {
        let c = db();
        let now = ms(DAY, 20, 0, 0);
        book(&c, 1, "Comic", "cbz", 10, Some(9.0 / 164.0), Some(now - 1000));
        c.execute("UPDATE books SET location = '9', place_at = 50, peer_synced_at = 50, peer_place = ?1 WHERE id = 1",
            [json!({ "page": 9, "at": 50, "device": "samsung SM-A155F" }).to_string()]).unwrap();
        let cont = home_dashboard(&c, now).unwrap().continue_reading.unwrap();
        assert_eq!((cont.last_device.as_str(), cont.page, cont.pages), ("samsung SM-A155F", Some(9), Some(164)));
        // read here since: this PC's
        c.execute("UPDATE books SET place_at = 60 WHERE id = 1", []).unwrap();
        assert_eq!(home_dashboard(&c, now).unwrap().continue_reading.unwrap().last_device, "pc");
    }

    #[test]
    fn home_shows_what_he_kept_the_kinds_pie_and_the_devices() {
        let c = db();
        let now = ms(DAY, 20, 0, 0);
        book(&c, 1, "One", "epub", 10, Some(0.4), None);
        book(&c, 2, "Two", "cbz", 5, None, None);
        crate::kinds::set(&c, 1, "fiction").unwrap();
        // a highlight with his note, then a passage alone, then a word: the newest first, no passage words
        let h = crate::highlights::add(
            &c,
            &crate::highlights::NewHighlight {
                book_id: 1,
                cfi: "epubcfi(/6/4!/4/2,/1:0,/1:5)",
                text: "words from the book",
                chapter: Some("One"),
                fraction: Some(0.1),
                page_label: None,
                color: "yellow",
                style: "highlight",
                note: Some("my  own\nthought"),
                kind: None,
                tags: None,
            },
        )
        .unwrap();
        c.execute("UPDATE highlights SET created_at = ?2 WHERE id = ?1", params![h.id, now - 3000]).unwrap();
        c.execute(
            "INSERT INTO words (uuid, word, headword, book_id, meaning, created_at, updated_at) VALUES ('w', 'gruel', 'gruel', 1, 'thin porridge', ?1, ?1)",
            [now - 1000],
        )
        .unwrap();
        let token = crate::peer::pair::new_token();
        crate::peer::pair::add_device(&c, "dev-1", "Galaxy", &token, now - 60_000).unwrap();
        crate::peer::pair::add_device(&c, "dev-2", "Old tablet", &crate::peer::pair::new_token(), now - 86_400_000).unwrap();
        let v = serde_json::to_value(home_dashboard(&c, now).unwrap()).unwrap();
        let latest = &v["kept"]["latest"];
        assert_eq!(latest.as_array().unwrap().len(), 2);
        assert_eq!(latest[0], json!({"type": "word", "id": latest[0]["id"], "kind": "word", "text": "gruel · thin porridge", "bookId": 1, "chapter": null}));
        assert_eq!((latest[1]["type"].as_str(), latest[1]["kind"].as_str(), latest[1]["text"].as_str()), (Some("note"), Some("idea"), Some("my own thought")));
        assert!(!v["kept"].to_string().contains("words from the book"));
        assert_eq!(v["library"]["kinds"], json!([["Fiction", 1, 10], ["Unsorted", 1, 5]]));
        assert_eq!(v["library"]["kindsPending"], 1);
        let d = v["devices"].as_array().unwrap();
        assert_eq!(d.len(), 3);
        assert_eq!((d[0]["kind"].as_str(), d[1]["name"].as_str(), d[1]["online"].as_bool(), d[2]["online"].as_bool()), (Some("pc"), Some("Galaxy"), Some(true), Some(false)));
        assert_eq!(d[1]["lastSeenAt"], now - 60_000);
    }

    #[test]
    fn the_answer_has_the_contracts_shape() {
        let c = db();
        let now = ms(DAY, 20, 0, 0);
        book(&c, 1, "One", "epub", 10, Some(0.4), Some(now - 1000));
        crate::db::set_setting(&c, "reading.goal", "45").unwrap();
        let v = serde_json::to_value(home_dashboard(&c, now).unwrap()).unwrap();
        let keys = |v: &Value| v.as_object().unwrap().keys().cloned().collect::<std::collections::BTreeSet<_>>();
        let want = |s: &[&str]| s.iter().map(|x| x.to_string()).collect::<std::collections::BTreeSet<_>>();
        assert_eq!(
            keys(&v),
            want(&["at", "today", "goal", "streak", "week", "todayDetail", "year", "months", "hours", "weekdays", "continue",
                "bookDays", "reading", "recent", "almostDone", "upNext", "topWeek", "finished", "library", "kept",
                "twoWeekHours", "weekSittings", "recentDays", "periods", "libraryPath", "recentlyAdded", "devices", "goalDays"])
        );
        assert_eq!(keys(&v["goal"]), want(&["minutes", "todaySeconds"]));
        assert_eq!(v["goal"]["minutes"], 45);
        assert_eq!(keys(&v["streak"]), want(&["days", "best"]));
        assert_eq!(
            keys(&v["week"]),
            want(&["seconds", "pcSeconds", "deviceSeconds", "lastWeekSeconds", "pages", "sittings", "avgSittingSeconds", "days"])
        );
        assert_eq!(keys(&v["todayDetail"]), want(&["seconds", "pages", "firstAt", "sittings"]));
        assert_eq!(keys(&v["year"]), want(&["year", "days"]));
        assert_eq!(
            keys(&v["continue"]),
            want(&["bookId", "title", "author", "format", "size", "fraction", "page", "pages", "lastDevice", "lastAt", "secsLeft", "startFraction"])
        );
        assert_eq!(
            keys(&v["reading"][0]),
            want(&["bookId", "title", "author", "format", "fraction", "openedAt", "lastDevice", "secsLeft"])
        );
        assert_eq!(keys(&v["finished"]), want(&["year", "month", "week"]));
        assert_eq!(keys(&v["library"]), want(&["books", "bytes", "authors", "gone", "formats", "kinds", "kindsPending"]));
        assert_eq!(keys(&v["kept"]), want(&["highlights", "words", "notes", "latest"]));
        assert_eq!(keys(&v["devices"][0]), want(&["id", "name", "kind", "lastSeenAt", "online"]));
        assert_eq!((v["devices"][0]["kind"].as_str(), v["devices"][0]["online"].as_bool()), (Some("pc"), Some(true)));
        assert_eq!(v["goalDays"].as_array().unwrap().len(), 7);
        assert_eq!(v["goalDays"][6], json!(["2026-11-20", 0]));
        assert_eq!(v["months"].as_array().unwrap().len(), 12);
        assert_eq!(v["hours"].as_array().unwrap().len(), 24);
        assert_eq!(v["weekdays"].as_array().unwrap().len(), 7);
        assert_eq!(v["week"]["days"][0], json!(["2026-11-16", 0, 0]));
        assert_eq!(v["bookDays"].as_array().unwrap().len(), 14);
        assert_eq!(v["bookDays"][13], json!(["2026-11-20", 0, 0, 0, null]));
        assert!(v["todayDetail"]["firstAt"].is_null());
        assert_eq!(v["twoWeekHours"].as_array().unwrap().len(), 14);
        assert_eq!((v["twoWeekHours"][0][0].as_str(), v["twoWeekHours"][13][0].as_str()), (Some("2026-11-07"), Some("2026-11-20")));
        assert_eq!(v["twoWeekHours"][13][1].as_array().unwrap().len(), 24);
        assert_eq!(v["weekSittings"].as_array().unwrap().len(), 7);
        assert_eq!(v["weekSittings"][6], json!(["2026-11-20", []]));
        assert_eq!(v["recentDays"].as_array().unwrap().len(), 30);
        assert_eq!(v["recentDays"][29], json!(["2026-11-20", 0, 0, 0, 0]));
        assert_eq!(keys(&v["periods"]), want(&["month", "year"]));
        assert_eq!(keys(&v["periods"]["month"]), want(&["seconds", "pages", "finished", "change", "topBooks"]));
        assert_eq!(keys(&v["periods"]["year"]), want(&["seconds", "pages", "finished", "change", "topBooks"]));
        assert!(v["periods"]["month"]["change"].is_null());
        assert!(v["libraryPath"].is_null());
        // a book added with no folder (opened from anywhere) is new; the item has its time and size too
        assert_eq!(
            keys(&v["recentlyAdded"][0]),
            want(&["bookId", "title", "author", "format", "fraction", "openedAt", "lastDevice", "secsLeft", "addedAt", "size"])
        );
        // nothing read and nothing open: still the whole shape, "continue" null
        let empty = serde_json::to_value(home_dashboard(&db(), now).unwrap()).unwrap();
        assert!(empty["continue"].is_null());
        assert_eq!(empty["bookDays"], json!([]));
        assert_eq!(empty["recentlyAdded"], json!([]));
        assert_eq!(keys(&empty).len(), 28);
    }

    #[test]
    fn the_first_days_come_from_the_places_already_kept() {
        let c = db();
        let at = ms(DAY, 10, 0, 0);
        book(&c, 1, "One", "epub", 10, Some(0.4), Some(at));
        c.execute("UPDATE books SET place_at = ?1 WHERE id = 1", [at]).unwrap();
        c.execute_batch(SCHEMA_V14).unwrap();
        let f: f64 = c.query_row("SELECT fraction FROM book_day WHERE book_id = 1 AND day = ?1", [DAY], |r| r.get(0)).unwrap();
        assert_eq!(f, 0.4);
    }

    #[test]
    fn the_two_weeks_grid_runs_monday_to_sunday_hour_by_hour() {
        let c = db();
        book(&c, 1, "Here", "epub", 10, Some(0.3), None);
        // last week's Monday 9 pm, this Friday 7 am (PC) and a phone's book not on this PC at 11 pm on Wednesday
        crate::db::add_reading(&c, "2026-11-09", 21, Some(1), 600, 0).unwrap();
        crate::db::add_reading(&c, DAY, 7, Some(1), 300, 2).unwrap();
        crate::db::add_reading(&c, DAY, 7, Some(1), 120, 0).unwrap();
        assert!(crate::peer::time::count_device_session(&c, "dev", None, ms("2026-11-18", 23, 0, 0), ms("2026-11-18", 23, 10, 0), 600).unwrap());
        // before the 14 days: not in the grid
        crate::db::add_reading(&c, "2026-11-06", 9, Some(1), 900, 0).unwrap();
        let h = home_dashboard(&c, ms(DAY, 20, 0, 0)).unwrap();
        let g = &h.two_week_hours;
        assert_eq!(g.len(), 14);
        // the 14 days ending today (Friday 20 Nov), oldest first
        assert_eq!((g[0].0.as_str(), g[13].0.as_str()), ("2026-11-07", DAY));
        assert_eq!(g[2].1[21], 600);
        assert_eq!(g[13].1[7], 420);
        assert_eq!(g[11].1[23], 600);
        assert_eq!(g.iter().map(|(_, h)| h.iter().sum::<i64>()).sum::<i64>(), 600 + 420 + 600);
    }

    #[test]
    fn the_last_seven_and_thirty_days_carry_sittings_pages_and_the_split() {
        let c = db();
        let now = ms(DAY, 20, 0, 0);
        book(&c, 1, "Here", "epub", 10, Some(0.3), Some(now - 1000));
        // this PC: two sittings on Tuesday (an hour apart), 4 pages; one 25 days ago
        for (d, h) in [("2026-10-26", 8), ("2026-11-17", 9), ("2026-11-17", 11)] {
            let t0 = ms(d, h, 0, 0);
            for i in 1..=8 {
                crate::db::add_reading(&c, d, h as u32, Some(1), 15, if i <= 2 { 1 } else { 0 }).unwrap();
                add_sitting(&c, 1, 15, t0 + i * 15_000).unwrap();
            }
        }
        // the phone: Thursday 10 minutes; 29 days ago (the first of the 30) 5 minutes; 30 days ago: outside
        assert!(crate::peer::time::count_device_session(&c, "dev", Some(1), ms("2026-11-19", 6, 0, 0), ms("2026-11-19", 6, 10, 0), 600).unwrap());
        assert!(crate::peer::time::count_device_session(&c, "dev", Some(1), ms("2026-10-22", 6, 0, 0), ms("2026-10-22", 6, 5, 0), 300).unwrap());
        assert!(crate::peer::time::count_device_session(&c, "dev", Some(1), ms("2026-10-21", 6, 0, 0), ms("2026-10-21", 6, 5, 0), 300).unwrap());
        let h = home_dashboard(&c, now).unwrap();
        let w = &h.week_sittings;
        assert_eq!(w.iter().map(|(d, _)| d.as_str()).collect::<Vec<_>>(), vec!["2026-11-14", "2026-11-15", "2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", DAY]);
        assert_eq!(w[3].1.len(), 2);
        assert_eq!(w[3].1[0], (ms("2026-11-17", 9, 0, 0), ms("2026-11-17", 9, 2, 0), "pc".into(), Some(1)));
        assert_eq!(w[5].1, vec![(ms("2026-11-19", 6, 0, 0), ms("2026-11-19", 6, 10, 0), "device".into(), Some(1))]);
        assert!(w[6].1.is_empty());
        let r = &h.recent_days;
        assert_eq!(r.len(), 30);
        assert_eq!(r[0], ("2026-10-22".into(), 0, 300, 0, 1));
        assert_eq!(r[4], ("2026-10-26".into(), 120, 0, 2, 1));
        assert_eq!(r[26], ("2026-11-17".into(), 240, 0, 4, 2));
        assert_eq!(r[28], ("2026-11-19".into(), 0, 600, 0, 1));
        assert_eq!(r[29], (DAY.into(), 0, 0, 0, 0));
        // the week's own figures still count from Monday only
        assert_eq!((h.week.sittings, h.week.pages), (3, 4));
    }

    #[test]
    fn thirty_days_and_the_year_compare_with_the_span_before() {
        let c = db();
        let now = ms(DAY, 20, 0, 0);
        book(&c, 1, "Long one", "epub", 10, Some(0.3), Some(now - 1000));
        book(&c, 2, "Short one", "epub", 10, Some(0.6), Some(now - 2000));
        // the last 30 days (21 Oct .. 20 Nov): 50 min of book 1, 20 of book 2 (3 pages); the 30 before: 40 min
        crate::db::add_reading(&c, "2026-11-01", 10, Some(1), 3000, 0).unwrap();
        crate::db::add_reading(&c, "2026-10-22", 10, Some(2), 1200, 3).unwrap();
        crate::db::add_reading(&c, "2026-10-01", 10, Some(1), 2400, 0).unwrap();
        // earlier this year: an hour (so the year has 2 h 50 m)
        crate::db::add_reading(&c, "2026-02-01", 10, Some(2), 3600, 5).unwrap();
        // last year: up to 20 Nov 2 h 16 m (the year is +25%); after 20 Nov doesn't count
        crate::db::add_reading(&c, "2025-03-01", 10, Some(1), 8160, 0).unwrap();
        crate::db::add_reading(&c, "2025-12-01", 10, Some(1), 9000, 0).unwrap();
        c.execute("UPDATE books SET finished_at = ?1 WHERE id = 2", [ms("2026-10-25", 9, 0, 0)]).unwrap();
        let p = home_dashboard(&c, now).unwrap().periods;
        assert_eq!((p.month.seconds, p.month.pages, p.month.finished), (4200, 3, 1));
        assert_eq!(p.month.change, Some(75.0));
        assert_eq!(p.month.top_books.iter().map(|t| (t.book_id, t.seconds)).collect::<Vec<_>>(), vec![(1, 3000), (2, 1200)]);
        assert_eq!((p.year.seconds, p.year.pages, p.year.finished), (10200, 8, 1));
        assert_eq!(p.year.change, Some(25.0));
        assert_eq!(p.year.top_books[0], Top { book_id: 1, title: "Long one".into(), seconds: 5400 });
        // nothing before: no change to show
        let c2 = db();
        crate::db::add_reading(&c2, DAY, 10, None, 60, 0).unwrap();
        let p2 = home_dashboard(&c2, now).unwrap().periods;
        assert_eq!((p2.month.change, p2.year.change), (None, None));
    }

    #[test]
    fn where_the_book_stood_when_its_two_weeks_began() {
        let c = db();
        let now = ms(DAY, 20, 0, 0);
        book(&c, 1, "Comic", "cbz", 10, Some(0.4), Some(now - 1000));
        crate::db::add_reading(&c, DAY, 9, Some(1), 600, 0).unwrap();
        // read for the first time inside the 14 days: it started at 0
        assert_eq!(home_dashboard(&c, now).unwrap().continue_reading.unwrap().start_fraction, Some(0.0));
        // read before the 14 days, with no place kept then: unknown
        crate::db::add_reading(&c, "2026-10-01", 9, Some(1), 600, 0).unwrap();
        assert_eq!(home_dashboard(&c, now).unwrap().continue_reading.unwrap().start_fraction, None);
        // the last day's end before the 14 days (7 Nov is day 1; 6 Nov is before, 7 Nov is not)
        note_book_day(&c, 1, 0.12, ms("2026-11-01", 21, 0, 0)).unwrap();
        note_book_day(&c, 1, 0.18, ms("2026-11-06", 21, 0, 0)).unwrap();
        note_book_day(&c, 1, 0.25, ms("2026-11-07", 21, 0, 0)).unwrap();
        assert_eq!(home_dashboard(&c, now).unwrap().continue_reading.unwrap().start_fraction, Some(0.18));
        // never read on this PC but added inside the 14 days: it started there
        let c = db();
        book(&c, 2, "New", "cbz", 20, Some(0.05), Some(now - 1000));
        c.execute("UPDATE books SET added_at = ?1 WHERE id = 2", [ms("2026-11-12", 9, 0, 0)]).unwrap();
        assert_eq!(home_dashboard(&c, now).unwrap().continue_reading.unwrap().start_fraction, Some(0.0));
        // ... unless it's a file that only moved (its old row, same title and size, is gone)
        book(&c, 3, "New", "cbz", 20, None, None);
        c.execute("UPDATE books SET missing = 1 WHERE id = 3", []).unwrap();
        assert_eq!(home_dashboard(&c, now).unwrap().continue_reading.unwrap().start_fraction, None);
    }

    #[test]
    fn the_library_path_names_the_local_folders() {
        let c = db();
        let now = ms(DAY, 20, 0, 0);
        assert_eq!(home_dashboard(&c, now).unwrap().library_path, None);
        c.execute(r"INSERT INTO folders (id, path, added_at) VALUES (1, 'D:\Books', 1)", []).unwrap();
        assert_eq!(home_dashboard(&c, now).unwrap().library_path.as_deref(), Some("D:\\Books"));
        c.execute(r"INSERT INTO folders (id, path, added_at) VALUES (2, 'E:\Comics', 2)", []).unwrap();
        assert_eq!(home_dashboard(&c, now).unwrap().library_path.as_deref(), Some("D:\\Books + E:\\Comics"));
    }

    #[test]
    fn recently_added_leaves_out_the_first_fill_and_moved_files() {
        let c = db();
        let now = ms(DAY, 20, 0, 0);
        let f0 = ms("2026-11-01", 10, 0, 0);
        c.execute(r"INSERT INTO folders (id, path, added_at) VALUES (1, 'D:\Books', ?1)", [f0]).unwrap();
        // 1-3: the folder's first fill (its first day, the last one 23 h in); 4-12: added later, newest = 12
        for id in 1..=12 {
            book(&c, id, &format!("Book {id}"), "epub", 1000 + id, None, None);
            let at = if id <= 3 { f0 + id * 7 * 3_600_000 + if id == 3 { 2 * 3_600_000 } else { 0 } } else { f0 + 2 * 86_400_000 + id * 60_000 };
            c.execute("UPDATE books SET folder_id = 1, added_at = ?2 WHERE id = ?1", params![id, at]).unwrap();
        }
        // 11 is a file that moved: the gone row has its title and size
        book(&c, 99, "Book 11", "epub", 1011, None, None);
        c.execute("UPDATE books SET missing = 1, folder_id = 1, added_at = ?1 WHERE id = 99", [f0]).unwrap();
        // 10 is gone itself
        c.execute("UPDATE books SET missing = 1 WHERE id = 10", []).unwrap();
        let h = home_dashboard(&c, now).unwrap();
        let ids: Vec<i64> = h.recently_added.iter().map(|a| a.item.book_id).collect();
        assert_eq!(ids, vec![12, 9, 8, 7, 6, 5, 4]);
        let a = &h.recently_added[0];
        assert_eq!((a.added_at, a.size, a.item.title.as_str()), (f0 + 2 * 86_400_000 + 12 * 60_000, 1012, "Book 12"));
        // at most 8
        for id in 13..=20 {
            book(&c, id, &format!("Book {id}"), "epub", 1000 + id, None, None);
            c.execute("UPDATE books SET folder_id = 1, added_at = ?2 WHERE id = ?1", params![id, now - 1000 + id]).unwrap();
        }
        let ids: Vec<i64> = home_dashboard(&c, now).unwrap().recently_added.iter().map(|a| a.item.book_id).collect();
        assert_eq!(ids, vec![20, 19, 18, 17, 16, 15, 14, 13]);
    }
}
