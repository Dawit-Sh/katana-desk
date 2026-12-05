//! The Journal (milestone 7): the whole year of reading days, totals, the books read in a week, month
//! or year, and the charts (days of the week, hours of the day, hours each month, pages an hour).
//! Everything is counted from the reader's own 15-second ticks: `reading_days` (every day since
//! milestone 1) and `reading_log` (per hour and book, with the pages turned, since milestone 7).

use chrono::{Datelike, Duration, NaiveDate};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use std::collections::{BTreeMap, HashMap};

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct JBook {
    pub book_id: i64,
    pub title: String,
    pub author: Option<String>,
    pub format: String,
    pub cover: Option<String>,
    pub grimmory_id: Option<i64>,
    pub fraction: Option<f64>,
    pub finished_at: Option<i64>,
    pub seconds: i64,
    pub days: i64,
    pub pages: i64,
    pub highlights: i64,
    pub bookmarks: i64,
    pub last_day: String,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Journal {
    pub today: String,
    pub year: i32,
    /// every reading day of the last 400 days (seconds), oldest first
    pub days: Vec<(String, i64)>,
    pub period: String,
    pub from: String,
    pub period_seconds: i64,
    pub week_seconds: i64,
    pub year_seconds: i64,
    pub finished_year: i64,
    pub finished_period: i64,
    pub books: Vec<JBook>,
    /// Monday..Sunday: seconds read in the period, and how many of that weekday the period has had so far
    pub weekdays: Vec<i64>,
    pub weekday_count: Vec<i64>,
    /// 0..23: seconds read in each hour of the day, in the period (from the hourly log)
    pub hours: Vec<i64>,
    /// January..December of this year: seconds
    pub months: Vec<i64>,
    /// the last 16 weeks, oldest first: (Monday, pages turned, seconds read) from the hourly log
    pub speed: Vec<(String, i64, i64)>,
    pub best_day: Option<(String, i64)>,
    /// seconds that count before the hourly log began (reading days without a book), in the period
    pub unlogged_seconds: i64,
}

fn d(s: &NaiveDate) -> String {
    s.format("%Y-%m-%d").to_string()
}

pub fn period_start(today: NaiveDate, period: &str) -> NaiveDate {
    match period {
        "week" => today - Duration::days(today.weekday().num_days_from_monday() as i64),
        "month" => today.with_day(1).unwrap_or(today),
        _ => NaiveDate::from_ymd_opt(today.year(), 1, 1).unwrap_or(today),
    }
}

fn sum_days(conn: &Connection, from: &str, to: &str) -> rusqlite::Result<i64> {
    conn.query_row("SELECT COALESCE(SUM(seconds), 0) FROM reading_days WHERE day >= ?1 AND day <= ?2", params![from, to], |r| r.get(0))
}

fn ms_of(day: NaiveDate) -> i64 {
    use chrono::TimeZone;
    chrono::Local
        .from_local_datetime(&day.and_hms_opt(0, 0, 0).unwrap())
        .earliest()
        .map(|t| t.timestamp_millis())
        .unwrap_or(0)
}

/// `period` is "week", "month", "year" or a single day as "day:YYYY-MM-DD" (a reading day clicked in the
/// sidebar or the year map): the books, weekdays and hours are then that day's; the totals stay as they are.
pub fn stats(conn: &Connection, today: NaiveDate, period: &str) -> rusqlite::Result<Journal> {
    let one_day = period
        .strip_prefix("day:")
        .and_then(|s| NaiveDate::parse_from_str(s, "%Y-%m-%d").ok())
        .filter(|x| *x <= today);
    let period = match period {
        "week" | "month" | "year" => period,
        _ if one_day.is_some() => "day",
        _ => "year",
    };
    let t = d(&today);
    let from_date = one_day.unwrap_or_else(|| period_start(today, period));
    let to_date = one_day.unwrap_or(today);
    let from = d(&from_date);
    let to = d(&to_date);
    let year_start = NaiveDate::from_ymd_opt(today.year(), 1, 1).unwrap();
    let ys = d(&year_start);
    let since = d(&(today - Duration::days(400)));

    let mut st = conn.prepare("SELECT day, seconds FROM reading_days WHERE day >= ?1 AND seconds > 0 ORDER BY day")?;
    let days: Vec<(String, i64)> = st.query_map([&since], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<Result<_, _>>()?;

    let period_seconds = sum_days(conn, &from, &to)?;
    let week_seconds = sum_days(conn, &d(&period_start(today, "week")), &t)?;
    let year_seconds = sum_days(conn, &ys, &t)?;

    let to_ms = ms_of(to_date + Duration::days(1));
    let finished = |from: NaiveDate| -> rusqlite::Result<i64> {
        conn.query_row("SELECT COUNT(*) FROM books WHERE finished_at >= ?1 AND finished_at < ?2", [ms_of(from), to_ms], |r| r.get(0))
    };
    let finished_year = finished(year_start)?;
    let finished_period = finished(from_date)?;

    // the books read in the period, most time first
    let from_ms = ms_of(from_date);
    let mut st = conn.prepare(
        "SELECT l.book_id, b.title, b.author, b.format, b.cover, b.grimmory_id, b.fraction, b.finished_at,
                SUM(l.seconds), COUNT(DISTINCT l.day), SUM(l.pages), MAX(l.day),
                (SELECT COUNT(*) FROM highlights h WHERE h.book_id = l.book_id AND h.deleted_at IS NULL AND h.created_at >= ?2 AND h.created_at < ?4),
                (SELECT COUNT(*) FROM bookmarks m WHERE m.book_id = l.book_id AND m.deleted_at IS NULL AND m.created_at >= ?2 AND m.created_at < ?4)
         FROM reading_log l JOIN books b ON b.id = l.book_id
         WHERE l.day >= ?1 AND l.day <= ?3
         GROUP BY l.book_id
         ORDER BY SUM(l.seconds) DESC",
    )?;
    let books = st
        .query_map(params![from, from_ms, to, to_ms], |r| {
            Ok(JBook {
                book_id: r.get(0)?,
                title: r.get(1)?,
                author: r.get(2)?,
                format: r.get(3)?,
                cover: r.get(4)?,
                grimmory_id: r.get(5)?,
                fraction: r.get(6)?,
                finished_at: r.get(7)?,
                seconds: r.get(8)?,
                days: r.get(9)?,
                pages: r.get(10)?,
                last_day: r.get(11)?,
                highlights: r.get(12)?,
                bookmarks: r.get(13)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    let logged: i64 = books.iter().map(|b| b.seconds).sum();

    // days of the week in the period (reading_days counts every day, the hourly log or not)
    let mut weekdays = vec![0i64; 7];
    let mut weekday_count = vec![0i64; 7];
    for (day, secs) in &days {
        if day.as_str() >= from.as_str() && day.as_str() <= to.as_str() {
            if let Ok(x) = NaiveDate::parse_from_str(day, "%Y-%m-%d") {
                weekdays[x.weekday().num_days_from_monday() as usize] += secs;
            }
        }
    }
    let mut x = from_date;
    while x <= to_date {
        weekday_count[x.weekday().num_days_from_monday() as usize] += 1;
        x += Duration::days(1);
    }

    let mut hours = vec![0i64; 24];
    let mut st = conn.prepare("SELECT hour, SUM(seconds) FROM reading_log WHERE day >= ?1 AND day <= ?2 GROUP BY hour")?;
    for row in st.query_map([&from, &to], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)))? {
        let (h, s) = row?;
        if (0..24).contains(&h) {
            hours[h as usize] += s;
        }
    }

    let mut months = vec![0i64; 12];
    for (day, secs) in &days {
        if day.as_str() >= ys.as_str() {
            if let Ok(x) = NaiveDate::parse_from_str(day, "%Y-%m-%d") {
                months[x.month0() as usize] += secs;
            }
        }
    }

    // pages an hour, week by week (the last 16 weeks)
    let monday = period_start(today, "week");
    let first = monday - Duration::weeks(15);
    let mut speed: Vec<(String, i64, i64)> = (0..16).map(|i| (d(&(first + Duration::weeks(i))), 0, 0)).collect();
    let mut st = conn.prepare("SELECT day, SUM(pages), SUM(seconds) FROM reading_log WHERE day >= ?1 GROUP BY day")?;
    for row in st.query_map([d(&first)], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?, r.get::<_, i64>(2)?)))? {
        let (day, p, s) = row?;
        if let Ok(x) = NaiveDate::parse_from_str(&day, "%Y-%m-%d") {
            let w = (x - first).num_days() / 7;
            if (0..16).contains(&w) {
                speed[w as usize].1 += p;
                speed[w as usize].2 += s;
            }
        }
    }

    let best_day = days.iter().filter(|(day, _)| day.as_str() >= ys.as_str()).max_by_key(|(_, s)| *s).cloned();

    Ok(Journal {
        today: t,
        year: today.year(),
        days,
        period: period.to_string(),
        from,
        period_seconds,
        week_seconds,
        year_seconds,
        finished_year,
        finished_period,
        books,
        weekdays,
        weekday_count,
        hours,
        months,
        speed,
        best_day,
        unlogged_seconds: (period_seconds - logged).max(0),
    })
}

/// The Journal as Markdown: the year's totals, the months, and every book read this year.
pub fn markdown(j: &Journal, today_long: &str) -> String {
    let hm = |s: i64| {
        let m = (s + 30) / 60;
        if m >= 60 {
            format!("{} h {} min", m / 60, m % 60)
        } else {
            format!("{m} min")
        }
    };
    let mut out = format!("# Reading journal {}\n\nExported from Katana Desk on {today_long}.\n\n", j.year);
    let read_days = j.days.iter().filter(|(day, _)| day.starts_with(&j.year.to_string())).count();
    out.push_str(&format!(
        "- Read on {read_days} days, {} in all\n- Books finished: {}\n",
        hm(j.year_seconds),
        j.finished_year
    ));
    if let Some((day, s)) = &j.best_day {
        out.push_str(&format!("- Best day: {day}, {}\n", hm(*s)));
    }
    out.push_str("\n## Months\n\n");
    const M: [&str; 12] = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    for (i, s) in j.months.iter().enumerate() {
        if *s > 0 {
            out.push_str(&format!("- {}: {}\n", M[i], hm(*s)));
        }
    }
    out.push_str("\n## Books\n\n");
    for b in &j.books {
        let by = b.author.as_deref().map(|a| format!(" by {a}")).unwrap_or_default();
        let done = if b.finished_at.is_some() { ", finished" } else { "" };
        out.push_str(&format!("- **{}**{by}: {} over {} days{done}\n", b.title, hm(b.seconds), b.days));
    }
    out
}

// ---------- round 3: the Journal's days, its books table and its exports ----------
//
// Spoilers: nothing from inside a book here. A day lists his own notes (their text) and the words he kept with
// their meanings, and only counts the passages he highlighted.

/// One book read on a day: this PC's, a phone's or both (`bookId` null: a book a phone read that isn't here).
#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DayBook {
    pub book_id: Option<i64>,
    pub title: Option<String>,
    pub seconds: i64,
    pub pages: i64,
    /// "pc", "device" or "both"
    pub device: String,
}

/// A note he wrote that day: his own words only.
#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DayNote {
    pub id: i64,
    pub uuid: String,
    pub kind: String,
    pub text: String,
    pub book_id: i64,
    pub chapter: Option<String>,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DayWord {
    pub word: String,
    pub meaning: Option<String>,
    pub book_id: Option<i64>,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Day {
    pub day: String,
    pub seconds: i64,
    pub pc_seconds: i64,
    pub device_seconds: i64,
    pub pages: i64,
    /// [start ms, end ms, "pc" | "device", book id], by start
    pub sittings: Vec<(i64, i64, String, Option<i64>)>,
    pub books: Vec<DayBook>,
    /// the cards with his own words made that day (ids, and the same as uuids for a phone)
    pub notes: Vec<i64>,
    pub note_uuids: Vec<String>,
    /// those cards: his words, their kind and book
    pub kept: Vec<DayNote>,
    /// passages highlighted that day (a count: their words stay on the Notes page)
    pub highlights: i64,
    pub words: Vec<DayWord>,
}

fn day_of(ms: i64) -> String {
    use chrono::TimeZone;
    chrono::Local.timestamp_millis_opt(ms).earliest().map(|t| t.format("%Y-%m-%d").to_string()).unwrap_or_default()
}

/// The last `n` days (1..=400) ending today, oldest first, each with its reading, sittings, books, notes and words.
pub fn days(conn: &Connection, today: NaiveDate, n: i64, now_ms: i64) -> rusqlite::Result<Vec<Day>> {
    let n = n.clamp(1, 400);
    let from = today - Duration::days(n - 1);
    let (f, t) = (d(&from), d(&today));
    let (from_ms, to_ms) = (ms_of(from), ms_of(today + Duration::days(1)));
    let mut out: Vec<Day> = (0..n)
        .map(|i| Day {
            day: d(&(from + Duration::days(i))),
            seconds: 0,
            pc_seconds: 0,
            device_seconds: 0,
            pages: 0,
            sittings: vec![],
            books: vec![],
            notes: vec![],
            note_uuids: vec![],
            kept: vec![],
            highlights: 0,
            words: vec![],
        })
        .collect();
    let idx = |day: &str| -> Option<usize> {
        NaiveDate::parse_from_str(day, "%Y-%m-%d").ok().map(|x| (x - from).num_days()).filter(|i| (0..n).contains(i)).map(|i| i as usize)
    };

    let mut st = conn.prepare("SELECT day, seconds FROM reading_days WHERE day >= ?1 AND day <= ?2")?;
    for r in st.query_map([&f, &t], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))? {
        let (day, s) = r?;
        if let Some(i) = idx(&day) {
            out[i].seconds = s.max(0);
        }
    }
    let mut st = conn.prepare("SELECT day, SUM(seconds) FROM device_time WHERE day >= ?1 AND day <= ?2 GROUP BY day")?;
    for r in st.query_map([&f, &t], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))? {
        let (day, s) = r?;
        if let Some(i) = idx(&day) {
            out[i].device_seconds = s.max(0);
        }
    }

    // books: the hourly log (this PC's and a phone's time for books here), the phone's part, the phone's books not here
    let mut books: Vec<BTreeMap<Option<i64>, (i64, i64, i64)>> = vec![BTreeMap::new(); n as usize];
    let mut st = conn.prepare("SELECT day, book_id, SUM(seconds), SUM(pages) FROM reading_log WHERE day >= ?1 AND day <= ?2 GROUP BY day, book_id")?;
    for r in st.query_map([&f, &t], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?, r.get::<_, i64>(2)?, r.get::<_, i64>(3)?)))? {
        let (day, b, s, p) = r?;
        if let Some(i) = idx(&day) {
            out[i].pages += p;
            let e = books[i].entry(Some(b)).or_default();
            e.0 += s;
            e.1 += p;
        }
    }
    let mut st = conn.prepare(
        "SELECT day, book_id, SUM(seconds) FROM device_time WHERE day >= ?1 AND day <= ?2 AND seconds > 0 GROUP BY day, book_id",
    )?;
    for r in st.query_map([&f, &t], |r| Ok((r.get::<_, String>(0)?, r.get::<_, Option<i64>>(1)?, r.get::<_, i64>(2)?)))? {
        let (day, b, s) = r?;
        if let Some(i) = idx(&day) {
            let e = books[i].entry(b).or_default();
            e.2 += s;
            if b.is_none() {
                e.0 += s;
            }
        }
    }
    let titles: HashMap<i64, String> = {
        let ids: Vec<i64> = books.iter().flat_map(|m| m.keys().flatten().copied()).collect();
        let mut map = HashMap::new();
        let mut st = conn.prepare("SELECT title FROM books WHERE id = ?1")?;
        for id in ids {
            if let std::collections::hash_map::Entry::Vacant(v) = map.entry(id) {
                if let Some(t) = st.query_row([id], |r| r.get::<_, String>(0)).optional()? {
                    v.insert(t);
                }
            }
        }
        map
    };
    for (i, m) in books.into_iter().enumerate() {
        let mut list: Vec<DayBook> = m
            .into_iter()
            .filter(|(_, (s, p, dev))| *s > 0 || *p > 0 || *dev > 0)
            .map(|(b, (s, p, dev))| DayBook {
                book_id: b,
                title: b.and_then(|b| titles.get(&b).cloned()),
                seconds: s.max(dev),
                pages: p,
                device: (if dev <= 0 { "pc" } else if s - dev > 0 { "both" } else { "device" }).into(),
            })
            .collect();
        list.sort_by(|a, b| b.seconds.cmp(&a.seconds));
        out[i].books = list;
    }

    // sittings: this PC's and the phones'
    let mut st = conn.prepare("SELECT start_at, end_at, book_id FROM pc_sessions WHERE start_at >= ?1 AND start_at < ?2 ORDER BY start_at")?;
    for r in st.query_map([from_ms, to_ms], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?, r.get::<_, Option<i64>>(2)?)))? {
        let (a, b, book) = r?;
        if let Some(i) = idx(&day_of(a)) {
            out[i].sittings.push((a, b, "pc".into(), book));
        }
    }
    let mut st = conn.prepare("SELECT day, start_at, end_at, book_id FROM device_time WHERE day >= ?1 AND day <= ?2 AND seconds > 0")?;
    for r in st.query_map([&f, &t], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?, r.get::<_, i64>(2)?, r.get::<_, Option<i64>>(3)?)))? {
        let (day, a, b, book) = r?;
        if let Some(i) = idx(&day) {
            out[i].sittings.push((a, b.min(now_ms).max(a), "device".into(), book));
        }
    }

    // the cards made those days: his own words (a note, or a note with no passage); passages only counted
    let mut st = conn.prepare(
        "SELECT id, uuid, kind, note, book_id, chapter, created_at, text FROM highlights
         WHERE deleted_at IS NULL AND created_at >= ?1 AND created_at < ?2 ORDER BY created_at",
    )?;
    for r in st.query_map([from_ms, to_ms], |r| {
        Ok((
            r.get::<_, i64>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, Option<String>>(3)?,
            r.get::<_, i64>(4)?,
            r.get::<_, Option<String>>(5)?,
            r.get::<_, i64>(6)?,
            r.get::<_, String>(7)?,
        ))
    })? {
        let (id, uuid, kind, note, book_id, chapter, at, text) = r?;
        let Some(i) = idx(&day_of(at)) else { continue };
        if !text.trim().is_empty() {
            out[i].highlights += 1;
        }
        if let Some(words) = note.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
            out[i].notes.push(id);
            out[i].note_uuids.push(uuid.clone());
            out[i].kept.push(DayNote { id, uuid, kind, text: words, book_id, chapter });
        }
    }
    let mut st = conn.prepare("SELECT word, meaning, book_id, created_at FROM words WHERE created_at >= ?1 AND created_at < ?2 ORDER BY created_at")?;
    for r in st.query_map([from_ms, to_ms], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?, r.get::<_, Option<i64>>(2)?, r.get::<_, i64>(3)?))
    })? {
        let (word, meaning, book_id, at) = r?;
        if let Some(i) = idx(&day_of(at)) {
            out[i].words.push(DayWord { word, meaning, book_id });
        }
    }

    for day in &mut out {
        day.sittings.sort_by_key(|s| (s.0, s.1));
        // a day's total is the log's; when only sittings or the books say so, theirs
        let books_secs: i64 = day.books.iter().map(|b| b.seconds).sum();
        day.seconds = day.seconds.max(books_secs);
        day.device_seconds = day.device_seconds.min(day.seconds);
        day.pc_seconds = (day.seconds - day.device_seconds).max(0);
    }
    Ok(out)
}

/// A row of the Journal's Books table.
#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BookRow {
    pub book_id: i64,
    pub title: String,
    pub author: Option<String>,
    pub seconds: i64,
    pub pages: i64,
    pub sittings: i64,
    /// cards made in the period (highlights and notes)
    pub notes: i64,
    pub words: i64,
    /// the end of its last sitting (any time), else when it was last opened
    pub last_at: Option<i64>,
    pub fraction: Option<f64>,
}

/// The books read in a period (`week`, `month`, `year` or `all`), or that got cards or words in it, most time first.
pub fn book_rows(conn: &Connection, today: NaiveDate, period: &str) -> rusqlite::Result<Vec<BookRow>> {
    let from = match period {
        "all" => NaiveDate::from_ymd_opt(1970, 1, 1).unwrap(),
        "week" | "month" => period_start(today, period),
        _ => period_start(today, "year"),
    };
    let (f, t) = (d(&from), d(&today));
    let (from_ms, to_ms) = (ms_of(from), ms_of(today + Duration::days(1)));
    let mut st = conn.prepare(
        "WITH ids AS (
            SELECT book_id FROM reading_log WHERE day >= ?1 AND day <= ?2
            UNION SELECT book_id FROM device_time WHERE day >= ?1 AND day <= ?2 AND book_id IS NOT NULL AND seconds > 0
            UNION SELECT book_id FROM highlights WHERE deleted_at IS NULL AND created_at >= ?3 AND created_at < ?4
            UNION SELECT book_id FROM words WHERE book_id IS NOT NULL AND created_at >= ?3 AND created_at < ?4
         )
         SELECT b.id, b.title, b.author, b.fraction, b.opened_at,
            COALESCE((SELECT SUM(seconds) FROM reading_log l WHERE l.book_id = b.id AND l.day >= ?1 AND l.day <= ?2), 0),
            COALESCE((SELECT SUM(pages) FROM reading_log l WHERE l.book_id = b.id AND l.day >= ?1 AND l.day <= ?2), 0),
            (SELECT COUNT(*) FROM pc_sessions s WHERE s.book_id = b.id AND s.start_at >= ?3 AND s.start_at < ?4)
              + (SELECT COUNT(*) FROM device_time x WHERE x.book_id = b.id AND x.day >= ?1 AND x.day <= ?2 AND x.seconds > 0),
            (SELECT COUNT(*) FROM highlights h WHERE h.book_id = b.id AND h.deleted_at IS NULL AND h.created_at >= ?3 AND h.created_at < ?4),
            (SELECT COUNT(*) FROM words w WHERE w.book_id = b.id AND w.created_at >= ?3 AND w.created_at < ?4),
            MAX(COALESCE((SELECT MAX(end_at) FROM pc_sessions s WHERE s.book_id = b.id), 0),
                COALESCE((SELECT MAX(end_at) FROM device_time x WHERE x.book_id = b.id AND x.seconds > 0), 0))
         FROM ids JOIN books b ON b.id = ids.book_id",
    )?;
    let mut rows = st
        .query_map(params![f, t, from_ms, to_ms], |r| {
            let opened: Option<i64> = r.get(4)?;
            let last: i64 = r.get(10)?;
            Ok(BookRow {
                book_id: r.get(0)?,
                title: r.get(1)?,
                author: r.get(2)?,
                fraction: r.get(3)?,
                seconds: r.get(5)?,
                pages: r.get(6)?,
                sittings: r.get(7)?,
                notes: r.get(8)?,
                words: r.get(9)?,
                last_at: if last > 0 { Some(last) } else { opened },
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    rows.sort_by(|a, b| b.seconds.cmp(&a.seconds).then(b.last_at.cmp(&a.last_at)));
    Ok(rows)
}

fn hm(s: i64) -> String {
    let m = (s + 30) / 60;
    if m >= 60 {
        format!("{} h {} min", m / 60, m % 60)
    } else {
        format!("{m} min")
    }
}

/// Days as Markdown, newest first: time (PC and phone), pages, sittings, the books, his notes and the words.
/// Days with nothing in them are left out.
pub fn days_markdown(days: &[Day], kinds: &[crate::notes::Kind], today_long: &str) -> String {
    let mut out = format!("# Reading journal\n\nExported from Katana Desk on {today_long}.\n");
    for day in days.iter().rev() {
        if day.seconds == 0 && day.kept.is_empty() && day.words.is_empty() && day.highlights == 0 {
            continue;
        }
        let long = NaiveDate::parse_from_str(&day.day, "%Y-%m-%d").map(|x| x.format("%A %-d %B %Y").to_string()).unwrap_or(day.day.clone());
        out.push_str(&format!("\n## {long}\n\n"));
        let mut line = vec![hm(day.seconds)];
        if day.device_seconds > 0 && day.pc_seconds > 0 {
            line[0] = format!("{} (PC {}, phone {})", hm(day.seconds), hm(day.pc_seconds), hm(day.device_seconds));
        } else if day.device_seconds > 0 {
            line[0] = format!("{} on the phone", hm(day.seconds));
        }
        if day.pages > 0 {
            line.push(format!("{} page{}", day.pages, if day.pages == 1 { "" } else { "s" }));
        }
        if !day.sittings.is_empty() {
            line.push(format!("{} sitting{}", day.sittings.len(), if day.sittings.len() == 1 { "" } else { "s" }));
        }
        if day.highlights > 0 {
            line.push(format!("{} highlight{}", day.highlights, if day.highlights == 1 { "" } else { "s" }));
        }
        out.push_str(&line.join(" · "));
        out.push('\n');
        if !day.books.is_empty() {
            out.push_str("\nBooks:\n");
            for b in &day.books {
                let t = b.title.clone().unwrap_or_else(|| "A book on the phone".into());
                out.push_str(&format!("- {t}, {}\n", hm(b.seconds)));
            }
        }
        if !day.kept.is_empty() {
            out.push_str("\nNotes:\n");
            for n in &day.kept {
                let k = kinds.iter().find(|k| k.id == n.kind).map(|k| k.name.clone()).unwrap_or_else(|| n.kind.clone());
                out.push_str(&format!("- **{k}**: {}\n", n.text.replace("\r\n", "\n").replace('\n', "\n  ")));
            }
        }
        if !day.words.is_empty() {
            out.push_str("\nWords:\n");
            for w in &day.words {
                match w.meaning.as_deref().map(str::trim).filter(|m| !m.is_empty()) {
                    Some(m) => out.push_str(&format!("- {}: {}\n", w.word, m.split_whitespace().collect::<Vec<_>>().join(" "))),
                    None => out.push_str(&format!("- {}\n", w.word)),
                }
            }
        }
    }
    out
}

/// Every sitting of those days as CSV (UTF-8 with a byte-order mark): day, start, end, minutes, PC or phone, book.
pub fn sittings_csv(conn: &Connection, days: &[Day]) -> rusqlite::Result<String> {
    use chrono::TimeZone;
    let hhmm = |ms: i64| chrono::Local.timestamp_millis_opt(ms).earliest().map(|t| t.format("%H:%M").to_string()).unwrap_or_default();
    let field = |s: &str| if s.contains([',', '"', '\n', '\r']) { format!("\"{}\"", s.replace('"', "\"\"")) } else { s.to_string() };
    let mut st = conn.prepare("SELECT title, author FROM books WHERE id = ?1")?;
    let mut out = String::from("\u{feff}Day,Start,End,Minutes,Device,Book,Author\r\n");
    for day in days {
        for (a, b, dev, book) in &day.sittings {
            let (title, author) = match book {
                Some(id) => st.query_row([id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?))).optional()?.unwrap_or_default(),
                None => (String::new(), None),
            };
            out.push_str(
                &[
                    day.day.clone(),
                    hhmm(*a),
                    hhmm(*b),
                    (((b - a).max(0) + 30_000) / 60_000).to_string(),
                    if dev == "pc" { "PC".into() } else { "Phone".into() },
                    field(&title),
                    field(author.as_deref().unwrap_or("")),
                ]
                .join(","),
            );
            out.push_str("\r\n");
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn full_db() -> Connection {
        static N: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
        let n = N.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        let dir = std::env::temp_dir().join(format!("katana-journal-test-{}-{}-{n}", std::process::id(), crate::db::now()));
        std::fs::create_dir_all(&dir).unwrap();
        crate::db::Db::open(&dir.join("katana.db")).unwrap().0.into_inner().unwrap()
    }

    fn at(day: &str, h: u32) -> i64 {
        ms_of(NaiveDate::parse_from_str(day, "%Y-%m-%d").unwrap()) + h as i64 * 3_600_000
    }

    #[test]
    fn days_carry_time_sittings_books_his_notes_and_words_but_no_passages() {
        let c = full_db();
        c.execute_batch(
            "INSERT INTO books (id, path, format, title, author, size, added_at, fraction) VALUES
                (1, 'D:/1.epub', 'epub', 'One', 'Writer', 10, 1, 0.3), (2, 'D:/2.epub', 'epub', 'Two', NULL, 10, 1, NULL);",
        )
        .unwrap();
        let day = "2026-11-19";
        // this PC: 10 min, 10 pages, one sitting
        crate::db::add_reading(&c, day, 21, Some(1), 600, 10).unwrap();
        c.execute("INSERT INTO pc_sessions (book_id, start_at, end_at, seconds) VALUES (1, ?1, ?2, 600)", [at(day, 21), at(day, 21) + 600_000]).unwrap();
        // a phone: 5 min of the same book, 2 min of a book that isn't here
        for (key, book, secs, h) in [("k1", Some(1), 300, 22), ("k2", None, 120, 23)] {
            c.execute(
                "INSERT INTO device_time (key, device_id, book_id, day, hour, seconds, start_at, end_at) VALUES (?1, 'dev', ?2, ?3, ?4, ?5, ?6, ?7)",
                params![key, book, day, h, secs, at(day, h as u32), at(day, h as u32) + secs * 1000],
            )
            .unwrap();
            crate::db::add_reading(&c, day, h as u32, book, secs, 0).unwrap();
        }
        // a highlight with his note, a passage alone, a note with no passage, a word
        let mk = |cfi: &str, text: &str, note: Option<&str>| {
            crate::highlights::add(
                &c,
                &crate::highlights::NewHighlight {
                    book_id: 1,
                    cfi,
                    text,
                    chapter: Some("Ch 1"),
                    fraction: Some(0.1),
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
        };
        let a = mk("epubcfi(/6/2!/4/2,/1:0,/1:4)", "SECRET PASSAGE ONE", Some("My idea"));
        let b = mk("epubcfi(/6/2!/4/4,/1:0,/1:4)", "SECRET PASSAGE TWO", None);
        let own = crate::notes::add(&c, &crate::notes::NewNote { book_id: 1, note: "A question of mine".into(), kind: Some("q".into()), ..Default::default() }).unwrap();
        c.execute("UPDATE highlights SET created_at = ?1", [at(day, 12)]).unwrap();
        c.execute(
            "INSERT INTO words (uuid, word, headword, book_id, meaning, sentence, created_at, updated_at) VALUES ('w', 'gruel', 'gruel', 1, 'thin porridge', 'SECRET SENTENCE', ?1, ?1)",
            [at(day, 13)],
        )
        .unwrap();
        let today = NaiveDate::from_ymd_opt(2026, 11, 20).unwrap();
        let list = days(&c, today, 28, at("2026-11-20", 12)).unwrap();
        assert_eq!(list.len(), 28);
        assert_eq!((list[0].day.as_str(), list[27].day.as_str()), ("2026-10-24", "2026-11-20"));
        let d = &list[26];
        assert_eq!(d.day, day);
        assert_eq!((d.seconds, d.pc_seconds, d.device_seconds, d.pages), (1020, 600, 420, 10));
        assert_eq!(d.sittings.iter().map(|s| s.2.as_str()).collect::<Vec<_>>(), vec!["pc", "device", "device"]);
        assert_eq!(
            d.books,
            vec![
                DayBook { book_id: Some(1), title: Some("One".into()), seconds: 900, pages: 10, device: "both".into() },
                DayBook { book_id: None, title: None, seconds: 120, pages: 0, device: "device".into() },
            ]
        );
        assert_eq!(d.notes, vec![a, own.id]);
        assert_eq!(d.highlights, 2);
        assert_eq!(d.kept.iter().map(|k| (k.kind.as_str(), k.text.as_str())).collect::<Vec<_>>(), vec![("idea", "My idea"), ("q", "A question of mine")]);
        assert_eq!(d.words, vec![DayWord { word: "gruel".into(), meaning: Some("thin porridge".into()), book_id: Some(1) }]);
        let _ = b;
        let all = serde_json::to_string(&list).unwrap();
        assert!(!all.contains("SECRET"), "no words from the book in the Journal");
        // the books table
        let rows = book_rows(&c, today, "month").unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(
            (rows[0].book_id, rows[0].seconds, rows[0].pages, rows[0].sittings, rows[0].notes, rows[0].words, rows[0].fraction),
            (1, 900, 10, 2, 3, 1, Some(0.3))
        );
        assert_eq!(rows[0].last_at, Some(at(day, 22) + 300_000));
        assert!(book_rows(&c, today, "week").unwrap().len() == 1);
        // the exports
        let md = days_markdown(&list, &crate::notes::kinds(&c), "20 November 2026");
        assert!(md.contains("## Thursday 19 November 2026\n\n17 min (PC 10 min, phone 7 min) · 10 pages · 3 sittings · 2 highlights\n"));
        assert!(md.contains("- **Idea**: My idea\n- **Question**: A question of mine\n"));
        assert!(md.contains("- gruel: thin porridge\n"));
        assert!(md.contains("- A book on the phone, 2 min\n"));
        assert!(!md.contains("SECRET"));
        let csv = sittings_csv(&c, &list).unwrap();
        let lines: Vec<&str> = csv.trim_end().split("\r\n").collect();
        assert_eq!(lines.len(), 4);
        assert_eq!(lines[0], "\u{feff}Day,Start,End,Minutes,Device,Book,Author");
        assert_eq!(lines[1], "2026-11-19,21:00,21:10,10,PC,One,Writer");
        assert_eq!(lines[3], "2026-11-19,23:00,23:02,2,Phone,,");
    }

    #[test]
    fn periods_start_on_monday_first_and_new_year() {
        let t = NaiveDate::from_ymd_opt(2026, 11, 20).unwrap(); // a Friday
        assert_eq!(d(&period_start(t, "week")), "2026-11-16");
        assert_eq!(d(&period_start(t, "month")), "2026-11-01");
        assert_eq!(d(&period_start(t, "year")), "2026-01-01");
    }

    #[test]
    fn counts_from_the_log() {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(
            "CREATE TABLE books (id INTEGER PRIMARY KEY, title TEXT, author TEXT, format TEXT, cover TEXT, grimmory_id INTEGER, fraction REAL, finished_at INTEGER);
             CREATE TABLE reading_days (day TEXT PRIMARY KEY, seconds INTEGER);
             CREATE TABLE highlights (book_id INTEGER, deleted_at INTEGER, created_at INTEGER);
             CREATE TABLE bookmarks (book_id INTEGER, deleted_at INTEGER, created_at INTEGER);",
        )
        .unwrap();
        c.execute_batch(crate::db::SCHEMA_V7_LOG).unwrap();
        c.execute("INSERT INTO books VALUES (1, 'A', NULL, 'epub', NULL, NULL, 0.5, NULL)", []).unwrap();
        for (day, h, s, p) in [("2026-11-18", 21, 600, 12), ("2026-11-19", 7, 300, 4), ("2026-10-02", 21, 60, 1)] {
            crate::db::add_reading(&c, day, h, Some(1), s, p).unwrap();
        }
        let t = NaiveDate::from_ymd_opt(2026, 11, 20).unwrap();
        let j = stats(&c, t, "month").unwrap();
        assert_eq!(j.period_seconds, 900);
        assert_eq!(j.year_seconds, 960);
        assert_eq!(j.books.len(), 1);
        assert_eq!((j.books[0].seconds, j.books[0].days, j.books[0].pages), (900, 2, 16));
        assert_eq!(j.hours[21], 600);
        assert_eq!(j.weekdays[2], 600); // the 18th was a Wednesday
        assert_eq!(j.months[9], 60);
        assert_eq!(j.speed.last().unwrap().1, 16);
        assert_eq!(j.best_day.as_ref().unwrap().0, "2026-11-18");
        // one day: that day's book, weekday and hours; the totals stay
        let one = stats(&c, t, "day:2026-11-19").unwrap();
        assert_eq!((one.period.as_str(), one.from.as_str(), one.period_seconds), ("day", "2026-11-19", 300));
        assert_eq!((one.books[0].seconds, one.books[0].pages), (300, 4));
        assert_eq!((one.hours[7], one.hours[21]), (300, 0));
        assert_eq!(one.weekday_count.iter().sum::<i64>(), 1);
        assert_eq!(one.year_seconds, 960);
        // a day to come, or no date, is the year
        assert_eq!(stats(&c, t, "day:2026-12-01").unwrap().period, "year");
    }
}
