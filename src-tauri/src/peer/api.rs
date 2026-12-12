//! The requests a phone sends: pairing and matching (`/katana-sync/v1/...`), and Grimmory's own
//! `/api/v1/...` shapes for this PC's books, field for field as Katana's Grimmory client reads and writes
//! them (`GrimmoryDtos.kt`, `GrimmoryAnnotationsApi.kt`, `GrimmoryBookmarksApi.kt` on Android). Book ids
//! are this PC's; mark ids are this PC's rows. Times go out as UTC instants (`...Z`).

use super::pair::{self, Try};
use super::place::{self as pp, DeskPlace, PeerPlace};
use super::session::{Kind, PhoneSide};
use super::{changed, desk_id, desk_name, peer, PROTOCOL};
use crate::db;
use crate::grimmory::place::{Decision, ServerPlace, PENDING_MARGIN_MS};
use crate::grimmory::{conn_of, marks_sync, sync};
use crate::{highlights, marks, notes};
use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};
use std::io::Read;
use tauri::{AppHandle, Emitter};

const BODY_LIMIT: u64 = 4 << 20;

pub enum Body {
    Json(Value),
    File(super::books::FileAnswer),
    /// a picture made here (a cover, a page), with its tag for the phone's cache
    Bytes { data: Vec<u8>, mime: String, tag: Option<String> },
    /// JSON with its tag (Home's figures): the phone sends the tag back and gets a 304 while nothing changed
    Tagged { v: Value, tag: String },
    /// 304: the phone's copy is still this one
    NotModified(String),
}

pub struct Reply {
    pub status: u16,
    pub body: Option<Body>,
}

fn ok(v: Value) -> Reply {
    Reply { status: 200, body: Some(Body::Json(v)) }
}
fn done() -> Reply {
    Reply { status: 200, body: None }
}
fn fail(status: u16, message: &str) -> Reply {
    Reply { status, body: Some(Body::Json(json!({ "status": status, "message": message }))) }
}
/// A refusal with a word the phone acts on (`reason`), besides the words for people.
fn refuse(status: u16, reason: &str, message: &str) -> Reply {
    Reply { status, body: Some(Body::Json(json!({ "status": status, "reason": reason, "message": message }))) }
}

/// What a request carries besides its method and path.
pub struct Ask<'a> {
    pub auth: Option<&'a str>,
    pub body: &'a str,
    pub range: Option<&'a str>,
    pub if_range: Option<&'a str>,
    /// The caller's own address, when it's another machine on the network
    pub from: Option<std::net::Ipv4Addr>,
    /// What follows `?` in the address
    pub query: &'a str,
    pub if_none_match: Option<&'a str>,
    /// `X-Katana-Stream: 1`: the phone reads a book from here (a chapter, a page): not a sync to show
    pub stream: bool,
}

impl Ask<'_> {
    /// A number from the query (`?since=12&after=3`).
    fn num(&self, key: &str) -> Option<i64> {
        self.query.split('&').find_map(|kv| kv.split_once('=').filter(|(k, _)| *k == key).and_then(|(_, v)| v.parse().ok()))
    }
    /// A word from the query (`?period=month`).
    fn query_value(&self, key: &str) -> Option<String> {
        self.query.split('&').find_map(|kv| kv.split_once('=').filter(|(k, _)| *k == key).map(|(_, v)| v.to_string()))
    }
}

fn header(req: &tiny_http::Request, name: &'static str) -> Option<String> {
    req.headers().iter().find(|h| h.field.equiv(name)).map(|h| h.value.as_str().to_string())
}

pub fn handle(app: &AppHandle, mut req: tiny_http::Request) {
    let method = req.method().as_str().to_ascii_uppercase();
    // HEAD: a GET without its body (tiny_http leaves the body out), as a reader asks a file's size first
    let method = if method == "HEAD" { "GET".to_string() } else { method };
    let url = req.url().to_string();
    let path = url.split('?').next().unwrap_or("").to_string();
    let (auth, range, if_range) = (header(&req, "Authorization"), header(&req, "Range"), header(&req, "If-Range"));
    let query = url.split_once('?').map(|(_, q)| q.to_string()).unwrap_or_default();
    let if_none_match = header(&req, "If-None-Match");
    let stream = header(&req, "X-Katana-Stream").as_deref() == Some("1");
    let from = match req.remote_addr().map(|a| a.ip()) {
        Some(std::net::IpAddr::V4(ip)) if !ip.is_loopback() => Some(ip),
        _ => None,
    };
    if super::files::is_upload(&method, &path) {
        // a book file from a paired device: its body is the file, not JSON
        let (status, v) = super::files::receive(app, &mut req, &url, auth.as_deref());
        let json_type = tiny_http::Header::from_bytes(&b"Content-Type"[..], &b"application/json; charset=utf-8"[..]).unwrap();
        let reply = tiny_http::Response::from_data(v.to_string().into_bytes()).with_header(json_type);
        let _ = req.respond(reply.with_status_code(tiny_http::StatusCode(status)));
        return;
    }
    let mut body = String::new();
    let _ = req.as_reader().take(BODY_LIMIT).read_to_string(&mut body);
    let ask = Ask {
        auth: auth.as_deref(),
        body: &body,
        range: range.as_deref(),
        if_range: if_range.as_deref(),
        from,
        query: &query,
        if_none_match: if_none_match.as_deref(),
        stream,
    };
    let reply = route(app, &method, &path, &ask);
    let status = tiny_http::StatusCode(reply.status);
    // Every answer's size is known, so it goes out with its Content-Length, never chunked (tiny_http chunks
    // anything over 32 KB and then sends no length, not even to a HEAD, which a reader asks for a file's size)
    let whole = usize::MAX;
    let _ = match reply.body {
        Some(Body::Json(v)) => {
            let json_type = tiny_http::Header::from_bytes(&b"Content-Type"[..], &b"application/json; charset=utf-8"[..]).unwrap();
            req.respond(
                tiny_http::Response::from_data(v.to_string().into_bytes())
                    .with_header(json_type)
                    .with_status_code(status)
                    .with_chunked_threshold(whole),
            )
        }
        Some(Body::File(f)) => {
            let headers = f.headers.iter().filter_map(|(k, v)| tiny_http::Header::from_bytes(k.as_bytes(), v.as_bytes()).ok()).collect();
            req.respond(tiny_http::Response::new(status, headers, f.reader, Some(f.len as usize), None).with_chunked_threshold(whole))
        }
        Some(Body::Bytes { data, mime, tag }) => {
            let mut res = tiny_http::Response::from_data(data).with_status_code(status).with_chunked_threshold(whole);
            for (k, v) in [("Content-Type", Some(mime)), ("ETag", tag), ("Cache-Control", Some("private, max-age=31536000".to_string()))] {
                if let Some(h) = v.and_then(|v| tiny_http::Header::from_bytes(k.as_bytes(), v.as_bytes()).ok()) {
                    res.add_header(h);
                }
            }
            req.respond(res)
        }
        Some(Body::Tagged { v, tag }) => {
            let mut res = tiny_http::Response::from_data(v.to_string().into_bytes()).with_status_code(status).with_chunked_threshold(whole);
            for (k, v) in [("Content-Type", "application/json; charset=utf-8"), ("ETag", tag.as_str()), ("Cache-Control", "private, no-cache")] {
                if let Ok(h) = tiny_http::Header::from_bytes(k.as_bytes(), v.as_bytes()) {
                    res.add_header(h);
                }
            }
            req.respond(res)
        }
        Some(Body::NotModified(tag)) => {
            let mut res = tiny_http::Response::from_data(Vec::new()).with_status_code(status);
            if let Ok(h) = tiny_http::Header::from_bytes(&b"ETag"[..], tag.as_bytes()) {
                res.add_header(h);
            }
            req.respond(res)
        }
        None => req.respond(tiny_http::Response::from_data(Vec::new()).with_status_code(status)),
    };
}

fn route(app: &AppHandle, method: &str, path: &str, ask: &Ask) -> Reply {
    let segs: Vec<&str> = path.trim_matches('/').split('/').collect();
    let v: Value = serde_json::from_str(ask.body).unwrap_or(Value::Null);
    if let Some(ip) = ask.from {
        // the network phones reach this PC on (for the address the pairing screen shows)
        *peer(app).phone_ip.lock().unwrap() = Some(ip);
    }
    match (method, segs.as_slice()) {
        ("GET", ["katana-sync", "v1", "hello"]) => return hello(app),
        ("POST", ["katana-sync", "v1", "pair"]) => return pair_device(app, &v),
        _ => {}
    }
    let device = paired(&conn_of(app), ask.auth, db::now());
    let Some(device) = device else { return fail(401, "Not paired with this PC") };
    if let ("POST", ["katana-sync", "v1", "sync"]) = (method, segs.as_slice()) {
        return sync_said(app, &device, &v);
    }
    let reply = route_paired(app, method, &segs, &v, ask, &device);
    // reading from here (the list, covers, pages, a chapter's bytes, waiting for changes, Home's figures, the
    // notes and the journal) isn't a sync
    let reading = ask.stream
        || matches!(segs.as_slice(), ["katana-sync", "v1", "library" | "changes" | "dashboard" | "journal"] | ["katana-sync", "v1", "books", ..])
        || (method == "GET" && matches!(segs.as_slice(), ["katana-sync", "v1", "notes", ..]));
    if (200..300).contains(&reply.status) && !reading {
        super::touched(app, &device, Kind::of(method, &segs));
    }
    reply
}

/// The paired device whose token an `Authorization: Bearer <token>` header carries (and notes that it was seen).
pub fn paired(conn: &rusqlite::Connection, auth: Option<&str>, now: i64) -> Option<pair::Device> {
    let token = auth
        .map(str::trim)
        .and_then(|a| a.strip_prefix("Bearer ").or_else(|| a.strip_prefix("bearer ")))
        .map(str::trim)
        .unwrap_or("");
    if token.is_empty() {
        None
    } else {
        pair::device_for(conn, token, now)
    }
}

fn route_paired(app: &AppHandle, method: &str, segs: &[&str], v: &Value, ask: &Ask, device: &pair::Device) -> Reply {
    let num = |s: &str| s.parse::<i64>().ok();
    match (method, segs) {
        ("POST", ["katana-sync", "v1", "match"]) => match_books(app, v),
        ("GET", ["katana-sync", "v1", "reading"]) => ok(super::books::reading_json(&conn_of(app), sync::open_book_id())),
        ("GET", ["katana-sync", "v1", "reading-list"]) => ok(super::books::reading_list_json(&conn_of(app), sync::open_book_id())),
        ("GET", ["katana-sync", "v1", "words"]) => super::words::list_json(&conn_of(app)).map_or_else(|e| fail(500, &e.to_string()), ok),
        ("POST", ["katana-sync", "v1", "words"]) => super::words::post(app, v).map_or_else(|e| fail(500, &e), ok),
        ("GET", ["katana-sync", "v1", "reading-sessions"]) => own_reading(app),
        ("GET", ["katana-sync", "v1", "library"]) => library(app, ask),
        ("GET", ["katana-sync", "v1", "dashboard"]) => dashboard_reply(&conn_of(app), ask.if_none_match, db::now()),
        ("GET", ["katana-sync", "v1", "notes"]) => notes_since(&conn_of(app), ask.num("since").unwrap_or(0).max(0)),
        ("PUT", ["katana-sync", "v1", "notes", uuid]) => change_note(app, uuid, v),
        ("GET", ["katana-sync", "v1", "notes", uuid, "peek"]) => peek_note(app, uuid),
        ("GET", ["katana-sync", "v1", "journal"]) => journal_reply(
            &conn_of(app),
            ask.num("days").unwrap_or(28),
            ask.query_value("period").as_deref().unwrap_or("month"),
            db::now(),
        ),
        ("GET", ["katana-sync", "v1", "changes"]) => ok(super::library::changes(
            app,
            ask.num("since").unwrap_or(0),
            ask.num("wait").map_or(0, |w| w.max(0) as u64),
        )),
        ("GET", ["katana-sync", "v1", "books", id, "cover"]) => num(id).map_or_else(|| fail(404, "No such book"), |id| cover(app, id, ask)),
        ("GET", ["katana-sync", "v1", "books", id, "pages"]) => num(id).map_or_else(
            || fail(404, "No such book"),
            |id| super::library::pages_json(app, id).map_or_else(|e| fail(404, &e), ok),
        ),
        ("GET", ["katana-sync", "v1", "books", id, "pages", n]) => match (num(id), n.parse::<usize>().ok()) {
            (Some(id), Some(n)) => page(app, id, n, ask),
            _ => fail(404, "No such page"),
        },
        ("GET", ["api", "v1", "books", id, "content"]) => num(id).map_or_else(|| fail(404, "No such book"), |id| content(app, id, ask)),
        ("POST", ["api", "v1", "books", "progress"]) => progress(app, v, device),
        ("POST", ["api", "v1", "reading-sessions"]) => reading_session(app, v, device),
        ("POST", ["api", "v1", "books", "status"]) => set_status(app, v),
        ("POST", ["api", "v1", "books", "reset-progress"]) => reset(app, v),
        ("GET", ["api", "v1", "books", id]) => num(id).map_or_else(|| fail(404, "No such book"), |id| get_book(app, id)),
        ("GET", ["api", "v1", "annotations", "book", id]) => num(id).map_or_else(|| fail(404, "No such book"), |id| list_highlights(app, id)),
        ("POST", ["api", "v1", "annotations"]) => add_highlight(app, v),
        ("PUT", ["api", "v1", "annotations", id]) => num(id).map_or_else(|| fail(404, "No such highlight"), |id| change_highlight(app, id, v)),
        ("DELETE", ["api", "v1", "annotations", id]) => num(id).map_or_else(|| fail(404, "No such highlight"), |id| remove_highlight(app, id)),
        ("GET", ["api", "v1", "bookmarks", "book", id]) => num(id).map_or_else(|| fail(404, "No such book"), |id| list_bookmarks(app, id)),
        ("POST", ["api", "v1", "bookmarks"]) => add_bookmark(app, v),
        ("PUT", ["api", "v1", "bookmarks", id]) => num(id).map_or_else(|| fail(404, "No such bookmark"), |id| change_bookmark(app, id, v)),
        ("DELETE", ["api", "v1", "bookmarks", id]) => num(id).map_or_else(|| fail(404, "No such bookmark"), |id| remove_bookmark(app, id)),
        _ => fail(404, "Not found"),
    }
}

/// `/katana-sync/v1/library?since=&after=&limit=`: the books on this PC, a page at a time.
fn library(app: &AppHandle, ask: &Ask) -> Reply {
    let (since, after) = (ask.num("since").unwrap_or(0).max(0), ask.num("after").unwrap_or(0).max(0));
    let limit = ask.num("limit").map_or(super::library::PAGE_MAX, |n| n.max(1) as usize);
    // the db lock must be let go before desk_id() takes it again (a guard in a match head lives to its end)
    let page = super::library::library_json(&conn_of(app), since, after, limit);
    match page {
        Ok(mut v) => {
            v["deskId"] = json!(desk_id(app));
            ok(v)
        }
        Err(e) => fail(500, &e.to_string()),
    }
}

/// `/katana-sync/v1/dashboard`: Home's figures, the same answer as the Desk's own `home_dashboard`. Its tag
/// is made from everything in it but `at` (the time it was made), so a phone that sends it back in
/// `If-None-Match` gets a 304 while nothing it shows has changed.
pub fn dashboard_reply(conn: &rusqlite::Connection, if_none_match: Option<&str>, now: i64) -> Reply {
    let home = match crate::home::home_dashboard(conn, now) {
        Ok(h) => h,
        Err(e) => return fail(500, &e.to_string()),
    };
    let mut v = match serde_json::to_value(&home) {
        Ok(v) => v,
        Err(e) => return fail(500, &e.to_string()),
    };
    v["at"] = json!(0);
    // a phone's last call moves its "last seen" every time: that alone isn't a change to Home
    let seen: Vec<Value> = v["devices"].as_array().map(|d| d.iter().map(|x| x["lastSeenAt"].clone()).collect()).unwrap_or_default();
    if let Some(d) = v["devices"].as_array_mut() {
        for x in d.iter_mut() {
            x["lastSeenAt"] = json!(0);
        }
    }
    let digest = <sha2::Sha256 as sha2::Digest>::digest(v.to_string().as_bytes());
    if let Some(d) = v["devices"].as_array_mut() {
        for (x, at) in d.iter_mut().zip(seen) {
            x["lastSeenAt"] = at;
        }
    }
    let tag = format!("\"d{}\"", digest[..12].iter().map(|b| format!("{b:02x}")).collect::<String>());
    if if_none_match.map(str::trim) == Some(tag.as_str()) {
        return Reply { status: 304, body: Some(Body::NotModified(tag)) };
    }
    v["at"] = json!(home.at);
    Reply { status: 200, body: Some(Body::Tagged { v, tag }) }
}

/// A picture with its tag: 304 when the phone already has this one.
fn picture(data: Vec<u8>, mime: String, tag: Option<String>, ask: &Ask) -> Reply {
    if tag.is_some() && ask.if_none_match.map(str::trim) == tag.as_deref() {
        return Reply { status: 304, body: None };
    }
    Reply { status: 200, body: Some(Body::Bytes { data, mime, tag }) }
}

/// `/katana-sync/v1/books/{id}/cover?w=`: the cover, as wide as the phone shows it.
fn cover(app: &AppHandle, id: i64, ask: &Ask) -> Reply {
    let w = ask.num("w").map_or(300, |w| w.clamp(1, 4096) as u32);
    match super::library::cover(app, id, w) {
        Ok((data, tag)) => picture(data, "image/jpeg".into(), Some(tag), ask),
        Err((status, why)) => fail(status, why),
    }
}

/// `/katana-sync/v1/books/{id}/pages/{n}?w=`: one page of a comic (its own picture) or a DjVu book
/// (drawn at that width). Pages count from 0, as the reader's own `kpage://` does.
fn page(app: &AppHandle, id: i64, n: usize, ask: &Ask) -> Reply {
    let w = ask.num("w").map_or(1200, |w| w.clamp(100, 4096) as u32);
    match crate::pages::page_picture(app, id, n, w, false) {
        // a page never changes while its file doesn't: the file's size and time stand for it
        Ok((data, mime)) => {
            let stamp = conn_of(app)
                .query_row("SELECT size, mtime FROM books WHERE id = ?1", [id], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)))
                .optional()
                .ok()
                .flatten();
            let tag = stamp.map(|(s, m)| format!("\"p{id}-{n}-{w}-{s}-{m}\""));
            picture(data, mime, tag, ask)
        }
        Err(e) => fail(404, &e),
    }
}

/// A book's file, for a phone that doesn't have it (Grimmory's `.../content`, ranges and all).
fn content(app: &AppHandle, id: i64, ask: &Ask) -> Reply {
    let row: Option<(String, String, bool)> = conn_of(app)
        .query_row("SELECT path, format, missing <> 0 FROM books WHERE id = ?1", [id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
        .optional()
        .ok()
        .flatten();
    let Some((path, format, missing)) = row else { return fail(404, "No such book") };
    // the words say why (drive not connected, folder or file gone, locked, empty), so the phone can show them
    if missing {
        let why = crate::unreadable::why_unreadable(&path);
        return fail(404, why.as_deref().unwrap_or("That book's file isn't on this PC"));
    }
    // a phone bringing the book over (the whole file, or a download from its first byte) of a file whose own download
    // never finished, or that is empty or locked, gets the reason the reader shows, not a broken copy it can't open
    // (a file that isn't there at all keeps the 404 below, with its words)
    let there = std::fs::metadata(&path).map_or(false, |m| m.is_file());
    if there && ask.range.map_or(true, |r| r.trim().starts_with("bytes=0-")) {
        if let Some(words) = crate::unreadable::why_unreadable(&path) {
            return fail(422, &words);
        }
    }
    match super::books::file_answer(&path, &format.to_ascii_lowercase(), ask.range, ask.if_range) {
        Ok(f) => Reply { status: f.status, body: Some(Body::File(f)) },
        Err(status) => fail(status, crate::unreadable::why_unreadable(&path).as_deref().unwrap_or("That book's file can't be read")),
    }
}

/// A reading session on the device (Grimmory's shape), for the pace this PC's dashboard counts time left by.
fn reading_session(app: &AppHandle, v: &Value, device: &pair::Device) -> Reply {
    let Some(s) = super::pace::session_in(v) else { return fail(400, "bookId, startTime and endTime are needed") };
    let known = book_row(app, s.book_id).is_some();
    // the Journal, analytics, dashboard and the book's time count it once (a book not on this PC: the day only)
    let (logged, paced) = {
        let conn = conn_of(app);
        let logged = super::time::count_device_session(&conn, &device.device_id, known.then_some(s.book_id), s.start_at, s.end_at, s.seconds);
        let paced = if known { super::pace::take(&conn, &s, &device.device_id) } else { Ok(false) };
        // where the book stood when the session ended, for Home's days with it
        if let (true, Some(to)) = (known, s.to) {
            let _ = crate::home::note_book_day(&conn, s.book_id, to, s.end_at.min(db::now()));
        }
        (logged, paced)
    };
    match (logged, paced) {
        (Ok(logged), Ok(counted)) => {
            if counted || logged {
                let _ = app.emit("library-changed", ());
            }
            done()
        }
        (Err(e), _) | (_, Err(e)) => fail(500, &e.to_string()),
    }
}

/// This PC's own reading time for the device's Journal (never time that came from a device).
fn own_reading(app: &AppHandle) -> Reply {
    let id = desk_id(app);
    let sessions = super::time::own_sessions(&conn_of(app), &id, None);
    match sessions {
        Ok(sessions) => ok(json!({ "deskId": id, "sessions": sessions })),
        Err(e) => fail(500, &e.to_string()),
    }
}

/// Katana says its sync starts (`{"phase":"start"}`) or ended (`{"phase":"end", "books", "changed", "problem"}`).
fn sync_said(app: &AppHandle, device: &pair::Device, v: &Value) -> Reply {
    match text(v, "phase").as_deref() {
        Some("start") => super::sync_started(app, device),
        Some("end") => super::sync_ended(app, device, serde_json::from_value::<PhoneSide>(v.clone()).unwrap_or_default()),
        _ => return fail(400, "phase is start or end"),
    }
    done()
}

// ---- pairing and matching ----

/// Asked without a pairing: who this is. Only Katana Desk answers `"app": "katana-desk"` with its id, so a
/// phone lists real desks only, not any computer with the port open.
fn hello(app: &AppHandle) -> Reply {
    let pairing = peer(app).pairing.lock().unwrap().current(db::now()).is_some();
    ok(json!({
        "app": "katana-desk",
        "protocol": PROTOCOL,
        "deskId": desk_id(app),
        "name": desk_name(),
        "version": env!("CARGO_PKG_VERSION"),
        // a code is showing on this PC's screen now
        "pairing": pairing,
        // what this PC serves besides protocol 1's (a phone checks these, not the version number)
        "features": ["library", "covers", "pages", "changes", "stream", "dashboard", "notes", "journal"],
        // every address this PC answers on: the home network's, and Tailscale's for away from home
        "addresses": super::net::addresses(),
    }))
}

fn text(v: &Value, key: &str) -> Option<String> {
    v.get(key).and_then(|x| x.as_str()).map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

fn pair_device(app: &AppHandle, v: &Value) -> Reply {
    let (Some(code), Some(device_id)) = (text(v, "code"), text(v, "deviceId")) else {
        return fail(400, "code and deviceId are needed");
    };
    let name = text(v, "deviceName").unwrap_or_else(|| "Katana".into());
    let now = db::now();
    let tried = peer(app).pairing.lock().unwrap().check(&code, now);
    match tried {
        Try::Locked => refuse(429, tried.reason(), "Too many wrong codes: try again in a minute"),
        Try::Wrong => refuse(403, tried.reason(), "That code isn't the one on this PC's screen"),
        Try::Expired => refuse(403, tried.reason(), "That code ran out: make a new one on this PC"),
        Try::Closed => refuse(403, tried.reason(), "No code is showing on this PC: Pair a device makes one"),
        Try::Ok => {
            let token = pair::new_token();
            if let Err(e) = pair::add_device(&conn_of(app), &device_id, &name, &token, now) {
                return fail(500, &e.to_string());
            }
            changed(app);
            ok(json!({ "token": token, "deskId": desk_id(app), "name": desk_name() }))
        }
    }
}

/// The same file = the same format, the exact size and KOReader's partial MD5.
fn match_books(app: &AppHandle, v: &Value) -> Reply {
    let conn = conn_of(app);
    let mut out = vec![];
    for b in v.get("books").and_then(|x| x.as_array()).into_iter().flatten() {
        let (Some(md5), Some(size), Some(format)) = (text(b, "md5"), b.get("size").and_then(|x| x.as_i64()), text(b, "format")) else {
            continue;
        };
        if let Some(id) = match_one(&conn, &md5, size, &format) {
            out.push(json!({ "key": b.get("key").cloned().unwrap_or(Value::Null), "bookId": id }));
        }
    }
    ok(json!({ "books": out }))
}

/// The book on this PC that is this file: the same format, the exact size and KOReader's partial MD5
/// (`books.hash`). A Local copy first when there are two.
pub fn match_one(conn: &rusqlite::Connection, md5: &str, size: i64, format: &str) -> Option<i64> {
    conn.query_row(
        "SELECT id FROM books WHERE lower(hash) = lower(?1) AND size = ?2 AND lower(format) = lower(?3) AND missing = 0
         ORDER BY (source = 'local') DESC, id LIMIT 1",
        params![md5, size, format],
        |r| r.get(0),
    )
    .optional()
    .ok()
    .flatten()
}

// ---- books ----

pub fn iso(ms: i64) -> Option<String> {
    chrono::DateTime::<chrono::Utc>::from_timestamp_millis(ms).map(|t| t.to_rfc3339_opts(chrono::SecondsFormat::Millis, true))
}

fn is_comic(format: &str) -> bool {
    crate::meta::is_comic(format)
}

fn paged(format: &str) -> bool {
    format == "pdf" || is_comic(format)
}

pub fn book_type(format: &str) -> String {
    if is_comic(format) {
        "CBX".into()
    } else {
        format.to_ascii_uppercase()
    }
}

struct BookRow {
    id: i64,
    path: String,
    format: String,
    title: String,
    author: Option<String>,
    size: i64,
    grimmory_id: Option<i64>,
    read_status: Option<String>,
    finished_at: Option<i64>,
    desk: DeskPlace,
    peer: Option<PeerPlace>,
}

fn book_row(app: &AppHandle, id: i64) -> Option<BookRow> {
    conn_of(app)
        .query_row(
            "SELECT b.id, b.path, b.format, b.title, b.author, b.size, b.grimmory_id,
                CASE WHEN b.grimmory_id IS NULL THEN b.read_status ELSE COALESCE(g.read_status, b.read_status) END,
                b.finished_at, b.location, b.fraction, b.href, b.place_at, b.peer_served_at, b.peer_synced_at, b.peer_place
             FROM books b LEFT JOIN gbooks g ON g.id = b.grimmory_id WHERE b.id = ?1",
            [id],
            |r| {
                let peer: Option<String> = r.get(15)?;
                Ok(BookRow {
                    id: r.get(0)?,
                    path: r.get(1)?,
                    format: r.get::<_, String>(2)?.to_ascii_lowercase(),
                    title: r.get(3)?,
                    author: r.get(4)?,
                    size: r.get(5)?,
                    grimmory_id: r.get(6)?,
                    read_status: r.get(7)?,
                    finished_at: r.get(8)?,
                    desk: DeskPlace {
                        location: r.get(9)?,
                        fraction: r.get(10)?,
                        href: r.get(11)?,
                        place_at: r.get(12)?,
                        served_at: r.get(13)?,
                        synced_at: r.get(14)?,
                    },
                    peer: peer.and_then(|s| serde_json::from_str(&s).ok()),
                })
            },
        )
        .optional()
        .ok()
        .flatten()
}

/// The place as Grimmory's book answer carries it: `epubProgress`, `pdfProgress` or `cbxProgress`
/// (percentages from 0 to 100, pages from 1). MOBI, AZW3 and FB2 go by how far through only.
pub fn progress_json(format: &str, s: &pp::Served) -> (&'static str, Value) {
    let pct = s.fraction.map(|f| (f.clamp(0.0, 1.0) * 100.0) as f32);
    if paged(format) {
        let page = s.page.or_else(|| s.cfi.as_deref().and_then(|c| c.parse::<i64>().ok())).filter(|n| *n >= 1);
        (if is_comic(format) { "cbxProgress" } else { "pdfProgress" }, json!({ "page": page, "percentage": pct }))
    } else if format == "epub" {
        let cfi = s.cfi.as_deref().filter(|c| c.starts_with("epubcfi("));
        ("epubProgress", json!({ "cfi": cfi, "href": s.href, "percentage": pct }))
    } else {
        ("epubProgress", json!({ "percentage": pct }))
    }
}

fn status_of(b: &BookRow, has_place: bool) -> String {
    match b.read_status.as_deref() {
        Some("UNREAD") | None if has_place => "READING".into(),
        Some(s) => s.into(),
        None => "UNREAD".into(),
    }
}

/// The book's last read time: its place's, or the day it was finished when that's later.
pub fn last_read(place_at: Option<i64>, finished_at: Option<i64>) -> Option<i64> {
    match (place_at, finished_at) {
        (Some(a), Some(b)) => Some(a.max(b)),
        (a, b) => a.or(b),
    }
}

/// A progress request's `dateFinished`: `Some(Some(ms))` finished then (a time more than a day ahead,
/// or one that can't be read, counts as now), `Some(None)` no longer finished (null), `None` not said.
pub fn finished_in(v: &Value, now: i64) -> Option<Option<i64>> {
    match v.get("dateFinished")? {
        Value::Null => Some(None),
        x => {
            let t = crate::grimmory::place::parse_time(x).and_then(|t| t.trusted(now)).unwrap_or(now);
            Some(Some(t))
        }
    }
}

fn get_book(app: &AppHandle, id: i64) -> Reply {
    let Some(b) = book_row(app, id) else { return fail(404, "No such book") };
    let served = pp::served(&b.desk, b.peer.as_ref());
    let status = status_of(&b, served.is_some());
    let kb = (b.size + 1023) / 1024;
    let file_name = std::path::Path::new(&b.path).file_name().map(|n| n.to_string_lossy().to_string());
    let authors: Vec<String> = b
        .author
        .as_deref()
        .map(|a| a.split([';', '&']).map(|x| x.trim().to_string()).filter(|x| !x.is_empty()).collect())
        .unwrap_or_default();
    let mut v = json!({
        "id": b.id,
        // Katana drops a book answer without a library (`toCatalogEntry`): this PC's books are one library
        "libraryId": 1,
        "libraryName": "Katana Desk",
        "bookType": book_type(&b.format),
        "title": b.title,
        "fileSizeKb": kb,
        "readStatus": status,
        "lastReadTime": last_read(served.as_ref().and_then(|s| s.at), if status == "READ" { b.finished_at } else { None }).and_then(iso),
        "metadata": { "title": b.title, "authors": authors },
        "primaryFile": {
            "id": b.id,
            "bookId": b.id,
            "fileName": file_name,
            "bookType": book_type(&b.format),
            "extension": b.format,
            "fileSizeKb": kb,
        },
    });
    if status == "READ" {
        if let Some(f) = b.finished_at {
            v["dateFinished"] = json!(iso(f));
        }
    }
    if let Some(s) = &served {
        let (key, p) = progress_json(&b.format, s);
        v[key] = p;
    }
    ok(v)
}

fn num_of(v: &Value, key: &str) -> Option<f64> {
    v.get(key).and_then(|x| x.as_f64())
}

/// A place in a progress request (Katana's `GrimmoryReadProgressRequestDto`: `fileProgress`, or the
/// older `epubProgress` / `pdfProgress` / `cbxProgress`), stamped `now`. `None`: no place in it.
pub fn incoming_place(format: &str, v: &Value, now: i64) -> Option<PeerPlace> {
    let (pos, href, pct, page) = if let Some(fp) = v.get("fileProgress").filter(|x| x.is_object()) {
        (text(fp, "positionData"), text(fp, "positionHref"), num_of(fp, "progressPercent"), None)
    } else {
        let p = ["epubProgress", "pdfProgress", "cbxProgress"].iter().find_map(|k| v.get(*k).filter(|x| x.is_object()))?;
        (text(p, "cfi"), text(p, "href"), num_of(p, "percentage"), p.get("page").and_then(|x| x.as_i64()))
    };
    let fraction = pct.map(|x| (x / 100.0).clamp(0.0, 1.0));
    let (cfi, page) = if paged(format) {
        let n = page.or_else(|| pos.as_deref().and_then(|s| s.parse::<i64>().ok())).filter(|n| *n >= 1);
        (n.map(|n| n.to_string()), n)
    } else if format == "epub" {
        (pos.filter(|c| c.starts_with("epubcfi(")), None)
    } else {
        (None, None)
    };
    let p = PeerPlace { cfi, href: if paged(format) { None } else { href }, fraction, page, at: now, device: None };
    p.has_place().then_some(p)
}

fn progress(app: &AppHandle, v: &Value, device: &pair::Device) -> Reply {
    let Some(id) = v.get("bookId").and_then(|x| x.as_i64()) else { return fail(400, "bookId is needed") };
    let Some(b) = book_row(app, id) else { return fail(404, "No such book") };
    let now = db::now();
    let Some(mut incoming) = incoming_place(&b.format, v, now) else { return done() };
    incoming.device = Some(device.name.clone());
    // the phone's newer place: a question about its earlier one is moot
    sync::drop_peer_offer(app, id);
    let d = pp::weigh(&b.desk, &incoming, b.peer.as_ref(), now);
    {
        let conn = conn_of(app);
        let _ = conn.execute(
            "UPDATE books SET peer_place = ?2, peer_synced_at = ?3 WHERE id = ?1",
            params![id, serde_json::to_string(&incoming).ok(), now],
        );
        if b.grimmory_id.is_none() {
            // a Local book read on a phone is being read
            let _ = conn.execute("UPDATE books SET read_status = 'READING' WHERE id = ?1 AND (read_status IS NULL OR read_status = 'UNREAD')", [id]);
        }
    }
    // finished on the phone (its dateFinished, or the end reached): Read here, with the day; a null
    // dateFinished (read again) makes it unfinished
    let finished = finished_in(v, now).or_else(|| (incoming.fraction.unwrap_or(0.0) >= 0.995).then_some(Some(now)));
    match finished {
        Some(Some(t)) => {
            let conn = conn_of(app);
            let was_read = b.read_status.as_deref() == Some("READ");
            let _ = conn.execute(
                "UPDATE books SET finished_at = CASE WHEN ?3 THEN COALESCE(finished_at, ?2) ELSE ?2 END WHERE id = ?1",
                params![id, t, was_read],
            );
            match b.grimmory_id {
                None => {
                    let _ = conn.execute("UPDATE books SET read_status = 'READ' WHERE id = ?1", [id]);
                }
                Some(gid) => {
                    let _ = conn.execute("UPDATE gbooks SET read_status = 'READ' WHERE id = ?1", [gid]);
                }
            }
            drop(conn);
            if let Some(gid) = b.grimmory_id.filter(|_| !was_read && crate::grimmory::g(app).signed_in()) {
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = sync::grimmory_set_status(app, gid, "READ".into()).await;
                });
            }
        }
        Some(None) => {
            let conn = conn_of(app);
            let _ = conn.execute("UPDATE books SET finished_at = NULL WHERE id = ?1", [id]);
            if b.grimmory_id.is_none() {
                let _ = conn.execute("UPDATE books SET read_status = 'READING' WHERE id = ?1 AND read_status = 'READ'", [id]);
            }
        }
        None => {}
    }
    let open = sync::is_open(id);
    match d {
        Decision::Keep | Decision::Clear => {}
        Decision::Push => {
            // this PC's place keeps its ground: it's what phones see
            let _ = conn_of(app).execute("UPDATE books SET peer_served_at = ?2 WHERE id = ?1", params![id, now]);
        }
        Decision::Apply { .. } if !open => take_place(app, id, &incoming.server()),
        // an open book never moves under the reader, and going back is asked: the reader asks
        Decision::Apply { .. } | Decision::Offer { .. } => sync::offer_from_peer(app, id, incoming.server(), &device.name),
    }
    let _ = app.emit("library-changed", ());
    done()
}

/// A book opens here: a phone's place that came in while it was closed and still waits (a restart loses
/// the question) is asked about again; a book with no place here simply takes it.
pub fn offer_if_waiting(app: &AppHandle, id: i64) {
    let Some(b) = book_row(app, id) else { return };
    let Some(p) = b.peer.as_ref().filter(|p| p.has_place()) else { return };
    if !b.desk.has_place() && pp::served(&b.desk, Some(p)).map_or(false, |s| s.from_peer) {
        take_place(app, id, &p.server());
    } else if pp::waiting(&b.desk, p) {
        sync::offer_from_peer(app, id, p.server(), p.device.as_deref().unwrap_or("Katana"));
    }
}

/// This PC takes a phone's place (a book linked to Grimmory then sends it up by its own sync).
pub fn take_place(app: &AppHandle, id: i64, p: &ServerPlace) {
    let now = db::now();
    let (format, linked): (String, bool) = match conn_of(app)
        .query_row("SELECT format, grimmory_id IS NOT NULL FROM books WHERE id = ?1", [id], |r| Ok((r.get(0)?, r.get(1)?)))
    {
        Ok(x) => x,
        Err(_) => return,
    };
    let format = format.to_ascii_lowercase();
    let location = if paged(&format) {
        p.page.map(|n| n.to_string()).or_else(|| p.cfi.clone())
    } else if format == "epub" {
        p.cfi.clone()
    } else {
        // MOBI, AZW3, FB2: how far through (the reader goes there)
        None
    };
    let _ = conn_of(app).execute(
        "UPDATE books SET location = ?2, fraction = ?3, href = ?4, place_at = ?5, peer_synced_at = ?5, opened_at = ?5,
            place_state = CASE WHEN grimmory_id IS NULL THEN place_state ELSE 'pending' END,
            finished_at = CASE WHEN ?3 >= 0.995 THEN COALESCE(finished_at, ?5) ELSE finished_at END
         WHERE id = ?1",
        params![id, location, p.fraction, if paged(&format) { None } else { p.href.clone() }, now],
    );
    if let Some(f) = p.fraction {
        // where the book stands today, for Home's days with it
        let _ = crate::home::note_book_day(&conn_of(app), id, f, now);
    }
    if linked {
        sync::schedule_push(app, id);
    }
    let _ = app.emit("library-changed", ());
}

fn ids_in(v: &Value) -> Vec<i64> {
    v.as_array().into_iter().flatten().filter_map(|x| x.as_i64()).collect()
}

fn set_status(app: &AppHandle, v: &Value) -> Reply {
    let Some(status) = text(v, "status") else { return fail(400, "status is needed") };
    if !sync::STATUSES.contains(&status.as_str()) {
        return fail(400, &format!("{status} isn't a reading status"));
    }
    let mut out = vec![];
    for id in ids_in(v.get("bookIds").unwrap_or(&Value::Null)) {
        let Some(b) = book_row(app, id) else { continue };
        {
            let conn = conn_of(app);
            match b.grimmory_id {
                Some(gid) => {
                    let _ = conn.execute("UPDATE gbooks SET read_status = ?2 WHERE id = ?1", params![gid, status]);
                    if status == "READ" {
                        let _ = crate::reads::mark_finished(&conn, id, b.read_status.as_deref() == Some("READ"));
                    }
                }
                None => {
                    let _ = crate::reads::set_local_status(&conn, id, &status);
                }
            }
        }
        if status == "UNREAD" {
            sync::clear(app, id);
        }
        if let Some(gid) = b.grimmory_id.filter(|_| crate::grimmory::g(app).signed_in()) {
            let (app, status) = (app.clone(), status.clone());
            tauri::async_runtime::spawn(async move {
                if let Err(e) = sync::grimmory_set_status(app, gid, status).await {
                    eprintln!("katana: a phone's status for Grimmory book {gid} waits: {e}");
                }
            });
        }
        out.push(json!({ "bookId": id, "readStatus": status }));
    }
    let _ = app.emit("library-changed", ());
    ok(Value::Array(out))
}

fn reset(app: &AppHandle, v: &Value) -> Reply {
    let now = db::now();
    let mut out = vec![];
    for id in ids_in(v) {
        let Some(b) = book_row(app, id) else { continue };
        // read here a moment ago, or open here: whoever reads on decides (as with a reset on Grimmory)
        // (a place taken from a phone isn't a read here)
        let read_here = b.desk.local(now).pending;
        let fresh = sync::is_open(id) || (read_here && b.desk.place_at.map_or(false, |a| a > now - PENDING_MARGIN_MS));
        if fresh {
            let _ = conn_of(app).execute(
                "UPDATE books SET peer_place = NULL, peer_served_at = ?2, peer_synced_at = ?2 WHERE id = ?1",
                params![id, now],
            );
        } else {
            sync::clear(app, id);
            match b.grimmory_id {
                Some(gid) => {
                    let _ = conn_of(app).execute("UPDATE gbooks SET read_status = 'UNREAD', progress = NULL WHERE id = ?1", [gid]);
                    if crate::grimmory::g(app).signed_in() {
                        let app = app.clone();
                        tauri::async_runtime::spawn(async move {
                            if let Err(e) = sync::grimmory_reset_progress(app, gid).await {
                                eprintln!("katana: a phone's reset for Grimmory book {gid} waits: {e}");
                            }
                        });
                    }
                }
                None => {
                    let _ = conn_of(app).execute("UPDATE books SET read_status = 'UNREAD' WHERE id = ?1", [id]);
                }
            }
        }
        out.push(json!({ "bookId": id, "readStatus": if fresh { status_of(&b, true) } else { "UNREAD".into() } }));
    }
    let _ = app.emit("library-changed", ());
    ok(Value::Array(out))
}

// ---- highlights ----

fn hl_json(h: &highlights::Highlight) -> Value {
    json!({
        "id": h.id,
        "uuid": h.uuid,
        "bookId": h.book_id,
        "cfi": h.cfi,
        "text": h.text,
        "color": marks_sync::color_hex(&h.color),
        "style": h.style,
        "note": h.note,
        "chapterTitle": h.chapter,
        "createdAt": iso(h.created_at),
        "updatedAt": iso(h.updated_at),
        "kind": h.kind,
        "tags": h.tags,
        "reviewAt": h.review_at,
        "reviewOut": h.review_out,
    })
}

/// A note with no passage, answered from the annotations route in the same shape as `hl_json`
/// (ISO times, `chapterTitle`), so a phone that reads annotations can read it.
fn note_annot_json(n: &notes::Note) -> Value {
    json!({
        "id": n.id,
        "uuid": n.uuid,
        "bookId": n.book_id,
        "cfi": n.cfi,
        "text": n.text,
        "color": marks_sync::color_hex(&n.color),
        "style": n.style,
        "note": n.note,
        "chapterTitle": n.chapter,
        "createdAt": iso(n.created_at),
        "updatedAt": iso(n.updated_at),
        "kind": n.kind,
        "tags": n.tags,
        "reviewAt": n.review_at,
        "reviewOut": n.review_out,
    })
}

/// A card for a phone (`/katana-sync/v1/notes`): times in ms.
pub fn note_json(n: &notes::Note) -> Value {
    json!({
        "id": n.id,
        "uuid": n.uuid,
        "bookId": n.book_id,
        "bookTitle": n.book_title,
        "bookAuthor": n.book_author,
        "kind": n.kind,
        "tags": n.tags,
        "text": n.text,
        "note": n.note,
        "chapter": n.chapter,
        "page": n.page,
        "fraction": n.fraction,
        "cfi": n.cfi,
        "color": marks_sync::color_hex(&n.color),
        "style": n.style,
        "createdAt": n.created_at,
        "updatedAt": n.updated_at,
        "reviewAt": n.review_at,
        "reviewOut": n.review_out,
    })
}

fn tags_in(v: &Value) -> Option<notes::TagsIn> {
    match v.get("tags") {
        Some(Value::Array(a)) => Some(notes::TagsIn::List(a.iter().filter_map(|x| x.as_str().map(String::from)).collect())),
        Some(Value::String(s)) => Some(notes::TagsIn::Text(s.clone())),
        _ => None,
    }
}

/// `reviewAt`: a number (ms) sets it, null clears it, missing leaves it.
fn review_in(v: &Value) -> (Option<Option<i64>>, Option<bool>) {
    let at = match v.get("reviewAt") {
        Some(Value::Null) => Some(None),
        Some(x) => x.as_i64().or_else(|| x.as_f64().map(|f| f as i64)).map(Some),
        None => None,
    };
    (at, v.get("reviewOut").and_then(|x| x.as_bool()))
}

/// `GET /katana-sync/v1/notes?since=ms`: the cards changed since then, the ones removed, and his kinds.
pub fn notes_since(conn: &rusqlite::Connection, since: i64) -> Reply {
    let at = db::now();
    match notes::changed_since(conn, since) {
        Ok((list, gone)) => ok(json!({
            "at": at,
            "notes": list.iter().map(note_json).collect::<Vec<_>>(),
            "gone": gone,
            "kinds": notes::kinds(conn),
        })),
        Err(e) => fail(500, &e.to_string()),
    }
}

/// `PUT /katana-sync/v1/notes/{uuid}` {kind?, tags?, note?, reviewAt?, reviewOut?}
fn change_note(app: &AppHandle, uuid: &str, v: &Value) -> Reply {
    let saved = change_note_in(&conn_of(app), uuid, v);
    match saved {
        Ok(n) => {
            marks_changed(app, n.book_id);
            let _ = app.emit("notes-changed", n.book_id);
            ok(note_json(&n))
        }
        Err(r) => r,
    }
}

pub fn change_note_in(conn: &rusqlite::Connection, uuid: &str, v: &Value) -> Result<notes::Note, Reply> {
    let Some(n) = notes::by_uuid(conn, uuid).ok().flatten() else { return Err(fail(404, "No such note")) };
    let note = match v.get("note") {
        Some(Value::String(s)) => Some(s.clone()),
        Some(Value::Null) => Some(String::new()),
        _ => None,
    };
    let kind = v.get("kind").and_then(|x| x.as_str()).and_then(|k| notes::kind_from_peer(conn, k));
    notes::update(conn, n.id, kind.as_deref(), tags_in(v).as_ref(), note.as_deref()).map_err(|e| fail(400, &e))?;
    let (at, out) = review_in(v);
    notes::set_review(conn, n.id, at, out).map_err(|e| fail(500, &e.to_string()))?;
    notes::get(conn, n.id).ok().flatten().ok_or_else(|| fail(404, "No such note"))
}

/// `GET /katana-sync/v1/notes/{uuid}/peek`: the passage in its paragraph (the book is read without the database held).
fn peek_note(app: &AppHandle, uuid: &str) -> Reply {
    let ask = peek_ask_of(&conn_of(app), uuid);
    peek_reply(ask)
}

pub fn peek_ask_of(conn: &rusqlite::Connection, uuid: &str) -> Option<notes::PeekAsk> {
    let n = notes::by_uuid(conn, uuid).ok().flatten()?;
    notes::peek_ask(conn, n.id).ok().flatten()
}

pub fn peek_reply(ask: Option<notes::PeekAsk>) -> Reply {
    match ask {
        Some(a) => ok(serde_json::to_value(notes::peek(&a)).unwrap_or(Value::Null)),
        None => fail(404, "No such note"),
    }
}

/// `GET /katana-sync/v1/journal?days=28&period=month`: the Journal's days and its Books table.
pub fn journal_reply(conn: &rusqlite::Connection, days: i64, period: &str, now: i64) -> Reply {
    let today = chrono::Local::now().date_naive();
    let period = if matches!(period, "week" | "month" | "year" | "all") { period } else { "month" };
    let d = crate::journal::days(conn, today, days, now);
    let b = crate::journal::book_rows(conn, today, period);
    match (d, b) {
        (Ok(d), Ok(b)) => ok(json!({ "at": now, "days": d, "period": period, "books": b })),
        (Err(e), _) | (_, Err(e)) => fail(500, &e.to_string()),
    }
}

fn book_exists(app: &AppHandle, id: i64) -> bool {
    conn_of(app).query_row("SELECT 1 FROM books WHERE id = ?1", [id], |_| Ok(())).is_ok()
}

fn marks_changed(app: &AppHandle, book_id: i64) {
    marks_sync::schedule(app, book_id);
    let _ = app.emit("marks-changed", book_id);
}

/// A book's highlights (EPUB places only, as on Grimmory); removed ones are gone.
fn list_highlights(app: &AppHandle, book_id: i64) -> Reply {
    if !book_exists(app, book_id) {
        return fail(404, "No such book");
    }
    let list = highlights::list(&conn_of(app), book_id).unwrap_or_default();
    ok(Value::Array(list.iter().filter(|h| h.cfi.starts_with("epubcfi(")).map(hl_json).collect()))
}

fn live_mark(app: &AppHandle, table: &str, id: i64) -> Option<i64> {
    let table = if table == "highlights" { "highlights" } else { "bookmarks" };
    conn_of(app)
        .query_row(&format!("SELECT book_id FROM {table} WHERE id = ?1 AND deleted_at IS NULL"), [id], |r| r.get(0))
        .optional()
        .ok()
        .flatten()
}

fn add_highlight(app: &AppHandle, v: &Value) -> Reply {
    let Some(book_id) = v.get("bookId").and_then(|x| x.as_i64()) else { return fail(400, "bookId is needed") };
    if !book_exists(app, book_id) {
        return fail(404, "No such book");
    }
    let kind = text(v, "kind").and_then(|k| notes::kind_from_peer(&conn_of(app), &k));
    let tags = tags_in(v);
    let uuid = text(v, "uuid");
    // no words from the book: a note with no passage, at a place (stays off Grimmory)
    if v.get("text").and_then(|x| x.as_str()).unwrap_or("").trim().is_empty() {
        let Some(note) = text(v, "note") else { return fail(400, "text or note is needed") };
        let n = notes::NewNote {
            book_id,
            note,
            kind,
            tags,
            cfi: text(v, "cfi"),
            fraction: v.get("fraction").and_then(|x| x.as_f64()),
            chapter: text(v, "chapterTitle").or_else(|| text(v, "chapter")),
            page: text(v, "page"),
            uuid,
        };
        let saved = notes::add(&conn_of(app), &n);
        return match saved {
            Ok(n) => {
                let _ = app.emit("marks-changed", book_id);
                let _ = app.emit("notes-changed", book_id);
                ok(note_annot_json(&n))
            }
            Err(e) => fail(400, &e),
        };
    }
    let Some(cfi) = text(v, "cfi") else { return fail(400, "cfi is needed") };
    let saved = {
        let conn = conn_of(app);
        // a phone's copy of one this PC has (the same uuid): that one, as it is
        if let Some(u) = uuid.as_deref() {
            if let Some(id) = conn
                .query_row("SELECT id FROM highlights WHERE uuid = ?1 AND deleted_at IS NULL", [u], |r| r.get::<_, i64>(0))
                .optional()
                .ok()
                .flatten()
            {
                return highlights::get(&conn, id).ok().flatten().map_or_else(|| fail(404, "No such highlight"), |h| ok(hl_json(&h)));
            }
        }
        let there: bool = conn
            .query_row("SELECT 1 FROM highlights WHERE book_id = ?1 AND cfi = ?2 AND deleted_at IS NULL", params![book_id, cfi], |_| Ok(()))
            .is_ok();
        if there {
            return fail(409, "This book already has a highlight there");
        }
        let words = v.get("text").and_then(|x| x.as_str()).unwrap_or("");
        let note = text(v, "note");
        let chapter = text(v, "chapterTitle");
        highlights::add(
            &conn,
            &highlights::NewHighlight {
                book_id,
                cfi: &cfi,
                text: words,
                chapter: chapter.as_deref(),
                fraction: None,
                page_label: None,
                color: marks_sync::color_name(v.get("color").and_then(|x| x.as_str())),
                style: marks_sync::style_name(v.get("style").and_then(|x| x.as_str())),
                note: note.as_deref(),
                kind: kind.as_deref(),
                tags: tags.as_ref(),
            },
        )
        .map(|h| {
            // the phone's own id stays the card's id, so the card is one card on both
            match uuid.as_deref() {
                Some(u) if conn.query_row("SELECT 1 FROM highlights WHERE uuid = ?1", [u], |_| Ok(())).optional().ok().flatten().is_none() => {
                    let _ = conn.execute("UPDATE highlights SET uuid = ?2 WHERE id = ?1 AND remote_id IS NULL", params![h.id, u]);
                    highlights::get(&conn, h.id).ok().flatten().unwrap_or(h)
                }
                _ => h,
            }
        })
    };
    match saved {
        Ok(h) => {
            marks_changed(app, book_id);
            ok(hl_json(&h))
        }
        Err(e) => fail(500, &e.to_string()),
    }
}

fn change_highlight(app: &AppHandle, id: i64, v: &Value) -> Reply {
    let Some(book_id) = live_mark(app, "highlights", id) else { return fail(404, "No such highlight") };
    let saved = {
        let conn = conn_of(app);
        let old = highlights::get(&conn, id).ok().flatten();
        let color = v.get("color").and_then(|x| x.as_str()).map(|c| marks_sync::color_name(Some(c))).or(old.as_ref().map(|h| h.color.as_str())).unwrap_or("yellow").to_string();
        let style = v.get("style").and_then(|x| x.as_str()).map(|s| marks_sync::style_name(Some(s))).or(old.as_ref().map(|h| h.style.as_str())).unwrap_or("highlight").to_string();
        // an empty note removes it; a missing one stays as it is
        let note = match v.get("note") {
            Some(Value::String(s)) => Some(s.clone()),
            _ => old.as_ref().and_then(|h| h.note.clone()),
        };
        let kind = v.get("kind").and_then(|x| x.as_str()).and_then(|k| notes::kind_from_peer(&conn, k));
        if let Err(e) = notes::set_kind_tags(&conn, id, kind.as_deref(), tags_in(v).as_ref()) {
            return fail(400, &e);
        }
        let (at, out) = review_in(v);
        highlights::update(&conn, id, &color, &style, note.as_deref())
            .and_then(|_| notes::set_review(&conn, id, at, out))
            .and_then(|_| highlights::get(&conn, id))
    };
    match saved {
        Ok(Some(h)) => {
            marks_changed(app, book_id);
            ok(hl_json(&h))
        }
        Ok(None) => fail(404, "No such highlight"),
        Err(e) => fail(500, &e.to_string()),
    }
}

fn remove_highlight(app: &AppHandle, id: i64) -> Reply {
    let Some(book_id) = live_mark(app, "highlights", id) else { return fail(404, "No such highlight") };
    let _ = highlights::remove(&conn_of(app), id);
    marks_changed(app, book_id);
    Reply { status: 204, body: None }
}

// ---- bookmarks ----

/// A bookmark's place here (`page:12` for a PDF's or comic's page) as Grimmory keeps it: a PDF's page
/// in `pageNumber`, a comic's page in `cfi`, an EPUB's CFI.
pub fn bm_place_out(format: &str, cfi: &str) -> (Option<String>, Option<i64>) {
    match cfi.strip_prefix("page:").and_then(|s| s.parse::<i64>().ok()) {
        Some(n) if format == "pdf" => (None, Some(n)),
        Some(n) => (Some(n.to_string()), None),
        None => (Some(cfi.to_string()), None),
    }
}

pub fn bm_place_in(format: &str, cfi: Option<&str>, page: Option<i64>) -> Option<String> {
    if let Some(n) = page.filter(|n| *n >= 1) {
        return Some(format!("page:{n}"));
    }
    let c = cfi.map(str::trim).filter(|c| !c.is_empty())?;
    match c.parse::<i64>() {
        Ok(n) if paged(format) && n >= 1 => Some(format!("page:{n}")),
        _ => Some(c.to_string()),
    }
}

fn format_of(app: &AppHandle, book_id: i64) -> Option<String> {
    conn_of(app)
        .query_row("SELECT format FROM books WHERE id = ?1", [book_id], |r| r.get::<_, String>(0))
        .optional()
        .ok()
        .flatten()
        .map(|f| f.to_ascii_lowercase())
}

fn bm_json(format: &str, b: &marks::Bookmark) -> Value {
    let (cfi, page) = bm_place_out(format, &b.cfi);
    json!({
        "id": b.id,
        "bookId": b.book_id,
        "cfi": cfi,
        "pageNumber": page,
        "title": b.title,
        "notes": b.note,
        "createdAt": iso(b.created_at),
        "updatedAt": iso(b.updated_at),
    })
}

fn list_bookmarks(app: &AppHandle, book_id: i64) -> Reply {
    let Some(format) = format_of(app, book_id) else { return fail(404, "No such book") };
    let list = marks::list(&conn_of(app), book_id).unwrap_or_default();
    ok(Value::Array(list.iter().map(|b| bm_json(&format, b)).collect()))
}

fn bookmark(app: &AppHandle, book_id: i64, id: i64) -> Option<marks::Bookmark> {
    marks::list(&conn_of(app), book_id).ok()?.into_iter().find(|b| b.id == id)
}

fn add_bookmark(app: &AppHandle, v: &Value) -> Reply {
    let Some(book_id) = v.get("bookId").and_then(|x| x.as_i64()) else { return fail(400, "bookId is needed") };
    let Some(format) = format_of(app, book_id) else { return fail(404, "No such book") };
    let page = v.get("pageNumber").and_then(|x| x.as_i64());
    let Some(place) = bm_place_in(&format, v.get("cfi").and_then(|x| x.as_str()), page) else {
        return fail(400, "cfi or pageNumber is needed");
    };
    let saved = {
        let conn = conn_of(app);
        let there = conn
            .query_row("SELECT 1 FROM bookmarks WHERE book_id = ?1 AND cfi = ?2 AND deleted_at IS NULL", params![book_id, place], |_| Ok(()))
            .is_ok();
        if there {
            return fail(409, "This book already has a bookmark there");
        }
        let label = place.strip_prefix("page:").map(String::from);
        let added = marks::add(
            &conn,
            &marks::NewMark { book_id, cfi: &place, fraction: None, page_label: label.as_deref(), chapter: None, excerpt: None },
        );
        match (added, text(v, "title")) {
            (Ok(b), Some(title)) => marks::update(&conn, b.id, Some(&title), None).map(|_| b.id),
            (Ok(b), None) => Ok(b.id),
            (Err(e), _) => Err(e),
        }
    };
    match saved.ok().and_then(|id| bookmark(app, book_id, id)) {
        Some(b) => {
            marks_changed(app, book_id);
            ok(bm_json(&format, &b))
        }
        None => fail(500, "The bookmark couldn't be saved"),
    }
}

fn change_bookmark(app: &AppHandle, id: i64, v: &Value) -> Reply {
    let Some(book_id) = live_mark(app, "bookmarks", id) else { return fail(404, "No such bookmark") };
    let format = format_of(app, book_id).unwrap_or_default();
    let Some(old) = bookmark(app, book_id, id) else { return fail(404, "No such bookmark") };
    // an empty one clears it; a missing one stays as it is
    let title = match v.get("title") {
        Some(Value::String(s)) => Some(s.clone()),
        _ => old.title.clone(),
    };
    let notes = match v.get("notes") {
        Some(Value::String(s)) => Some(s.clone()),
        _ => old.note.clone(),
    };
    let _ = marks::update(&conn_of(app), id, title.as_deref(), notes.as_deref());
    match bookmark(app, book_id, id) {
        Some(b) => {
            marks_changed(app, book_id);
            ok(bm_json(&format, &b))
        }
        None => fail(404, "No such bookmark"),
    }
}

fn remove_bookmark(app: &AppHandle, id: i64) -> Reply {
    let Some(book_id) = live_mark(app, "bookmarks", id) else { return fail(404, "No such bookmark") };
    let _ = marks::remove(&conn_of(app), id);
    marks_changed(app, book_id);
    Reply { status: 204, body: None }
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: i64 = 1_800_000_000_000;

    #[test]
    fn progress_requests_read_as_katana_sends_them() {
        let v = json!({ "bookId": 4, "fileProgress": { "bookFileId": 4, "positionData": "epubcfi(/6/8!/4/2)", "positionHref": "ch2.xhtml", "progressPercent": 41.5 } });
        let p = incoming_place("epub", &v, NOW).unwrap();
        assert_eq!(p.cfi.as_deref(), Some("epubcfi(/6/8!/4/2)"));
        assert_eq!(p.href.as_deref(), Some("ch2.xhtml"));
        assert!((p.fraction.unwrap() - 0.415).abs() < 1e-9);
        assert_eq!(p.at, NOW);
        // a PDF's page, the older shape
        let v = json!({ "bookId": 4, "pdfProgress": { "page": 12, "percentage": 10.0 } });
        let p = incoming_place("pdf", &v, NOW).unwrap();
        assert_eq!((p.cfi.as_deref(), p.page), (Some("12"), Some(12)));
        // a comic's page in fileProgress
        let v = json!({ "bookId": 4, "fileProgress": { "bookFileId": 4, "positionData": "7", "progressPercent": 30.0 } });
        assert_eq!(incoming_place("cbz", &v, NOW).unwrap().page, Some(7));
        // MOBI: how far through only
        let v = json!({ "bookId": 4, "epubProgress": { "cfi": "epubcfi(/6/2)", "percentage": 50.0 } });
        let p = incoming_place("mobi", &v, NOW).unwrap();
        assert_eq!((p.cfi, p.fraction), (None, Some(0.5)));
        // nothing in it
        assert!(incoming_place("epub", &json!({ "bookId": 4 }), NOW).is_none());
    }

    #[test]
    fn places_go_out_in_grimmorys_shapes() {
        let s = pp::Served { cfi: Some("epubcfi(/6/4)".into()), href: Some("c.xhtml".into()), fraction: Some(0.25), page: None, at: Some(NOW), from_peer: false };
        let (k, v) = progress_json("epub", &s);
        assert_eq!(k, "epubProgress");
        assert_eq!(v["cfi"], "epubcfi(/6/4)");
        assert_eq!(v["percentage"], 25.0);
        let s = pp::Served { cfi: Some("12".into()), href: None, fraction: Some(0.1), page: Some(12), at: Some(NOW), from_peer: false };
        assert_eq!(progress_json("pdf", &s).0, "pdfProgress");
        assert_eq!(progress_json("pdf", &s).1["page"], 12);
        assert_eq!(progress_json("cbr", &s).0, "cbxProgress");
        assert_eq!(iso(1_795_168_190_000).as_deref(), Some("2026-11-20T09:49:50.000Z"));
    }

    #[test]
    fn a_book_matches_by_format_size_and_partial_md5() {
        let conn = rusqlite::Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE books (id INTEGER PRIMARY KEY, hash TEXT, size INTEGER, format TEXT, missing INTEGER NOT NULL DEFAULT 0, source TEXT NOT NULL DEFAULT 'local');
             INSERT INTO books (id, hash, size, format, source) VALUES (3, 'abcdef0123', 1000, 'epub', 'grimmory');
             INSERT INTO books (id, hash, size, format) VALUES (7, 'abcdef0123', 1000, 'epub');
             INSERT INTO books (id, hash, size, format) VALUES (8, '99', 500, 'pdf');
             INSERT INTO books (id, hash, size, format, missing) VALUES (9, '77', 500, 'pdf', 1);",
        )
        .unwrap();
        // the Local copy first; any case of the hash and format
        assert_eq!(match_one(&conn, "ABCDEF0123", 1000, "EPUB"), Some(7));
        // a byte off, another format, another hash: not the same file
        assert_eq!(match_one(&conn, "abcdef0123", 1001, "EPUB"), None);
        assert_eq!(match_one(&conn, "abcdef0123", 1000, "PDF"), None);
        assert_eq!(match_one(&conn, "abcdef0124", 1000, "EPUB"), None);
        assert_eq!(match_one(&conn, "99", 500, "pdf"), Some(8));
        // a file that went missing isn't there to sync
        assert_eq!(match_one(&conn, "77", 500, "pdf"), None);
    }

    #[test]
    fn finished_books_carry_their_day() {
        assert_eq!(finished_in(&json!({ "dateFinished": "2026-11-20T09:49:50Z" }), NOW), Some(Some(1_795_168_190_000)));
        assert_eq!(finished_in(&json!({ "dateFinished": null }), NOW), Some(None));
        assert_eq!(finished_in(&json!({ "bookId": 2 }), NOW), None);
        // a day a week ahead counts as now
        assert_eq!(finished_in(&json!({ "dateFinished": "2027-06-01T00:00:00Z" }), 1_795_168_190_000), Some(Some(1_795_168_190_000)));
        assert_eq!(last_read(None, Some(5)), Some(5));
        assert_eq!(last_read(Some(9), Some(5)), Some(9));
        assert_eq!(last_read(None, None), None);
    }

    #[test]
    fn a_status_of_read_sets_the_finished_day_once() {
        let conn = rusqlite::Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE books (id INTEGER PRIMARY KEY, read_status TEXT, finished_at INTEGER);
             INSERT INTO books (id) VALUES (2);",
        )
        .unwrap();
        crate::reads::set_local_status(&conn, 2, "READ").unwrap();
        let first: Option<i64> = conn.query_row("SELECT finished_at FROM books WHERE id = 2", [], |r| r.get(0)).unwrap();
        assert!(first.is_some());
        // Read again: the day stays
        conn.execute("UPDATE books SET finished_at = 5 WHERE id = 2", []).unwrap();
        crate::reads::set_local_status(&conn, 2, "READ").unwrap();
        let again: i64 = conn.query_row("SELECT finished_at FROM books WHERE id = 2", [], |r| r.get(0)).unwrap();
        assert_eq!(again, 5);
        // Reading, then Read: a new day
        crate::reads::set_local_status(&conn, 2, "READING").unwrap();
        crate::reads::set_local_status(&conn, 2, "READ").unwrap();
        let later: i64 = conn.query_row("SELECT finished_at FROM books WHERE id = 2", [], |r| r.get(0)).unwrap();
        assert!(later > 5);
    }

    fn temp_db() -> rusqlite::Connection {
        static N: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
        let n = N.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        let dir = std::env::temp_dir().join(format!("katana-api-test-{}-{}-{n}", std::process::id(), crate::db::now()));
        std::fs::create_dir_all(&dir).unwrap();
        crate::db::Db::open(&dir.join("katana.db")).unwrap().0.into_inner().unwrap()
    }

    #[test]
    fn home_figures_need_a_paired_token() {
        let conn = temp_db();
        let token = pair::new_token();
        pair::add_device(&conn, "dev-1", "Galaxy", &token, NOW).unwrap();
        // no header, an empty one, another scheme, a wrong token: not paired (the route answers 401)
        assert!(paired(&conn, None, NOW).is_none());
        assert!(paired(&conn, Some("Bearer "), NOW).is_none());
        assert!(paired(&conn, Some(&format!("Basic {token}")), NOW).is_none());
        assert!(paired(&conn, Some(&format!("Bearer {}", pair::new_token())), NOW).is_none());
        assert_eq!(paired(&conn, Some(&format!("Bearer {token}")), NOW).map(|d| d.name).as_deref(), Some("Galaxy"));
        assert!(paired(&conn, Some(&format!("  bearer {token} ")), NOW).is_some());
    }

    #[test]
    fn home_figures_go_out_tagged_and_unchanged_ones_get_a_304() {
        let conn = temp_db();
        conn.execute(
            "INSERT INTO books (id, path, format, title, size, added_at, fraction, opened_at) VALUES (1, 'D:/a.cbz', 'cbz', 'A', 9, 1, 0.5, ?1)",
            [NOW - 1000],
        )
        .unwrap();
        let first = dashboard_reply(&conn, None, NOW);
        assert_eq!(first.status, 200);
        let Some(Body::Tagged { v, tag }) = first.body else { panic!("a tagged answer") };
        assert_eq!(v["at"], NOW);
        assert_eq!(v["continue"]["bookId"], 1);
        assert_eq!(v["library"]["formats"][0], json!(["CBZ", 1, 9]));
        assert!(tag.starts_with("\"d") && tag.ends_with('"'));
        // made again a second later with nothing changed: the same tag (the time it was made doesn't count)
        let again = dashboard_reply(&conn, Some(&tag), NOW + 1000);
        assert_eq!(again.status, 304);
        assert!(matches!(again.body, Some(Body::NotModified(ref t)) if *t == tag));
        // a page turned: a new tag
        conn.execute("UPDATE books SET fraction = 0.6 WHERE id = 1", []).unwrap();
        let moved = dashboard_reply(&conn, Some(&tag), NOW + 2000);
        assert_eq!(moved.status, 200);
        assert!(matches!(moved.body, Some(Body::Tagged { tag: ref t, .. }) if *t != tag));
    }

    fn body(r: Reply) -> Value {
        match r.body {
            Some(Body::Json(v)) | Some(Body::Tagged { v, .. }) => v,
            _ => Value::Null,
        }
    }

    fn a_book(conn: &rusqlite::Connection) {
        conn.execute(
            "INSERT INTO books (id, path, format, title, author, size, added_at, fraction) VALUES (1, 'D:/carol.epub', 'epub', 'A Christmas Carol', 'Dickens', 9, 1, 0.5)",
            [],
        )
        .unwrap();
    }

    fn a_card(conn: &rusqlite::Connection, cfi: &str, text: &str, note: Option<&str>) -> highlights::Highlight {
        highlights::add(
            conn,
            &highlights::NewHighlight {
                book_id: 1,
                cfi,
                text,
                chapter: Some("Stave One"),
                fraction: Some(0.2),
                page_label: None,
                color: "yellow",
                style: "highlight",
                note,
                kind: None,
                tags: Some(&notes::TagsIn::Text("#cold".into())),
            },
        )
        .unwrap()
    }

    #[test]
    fn annotations_carry_kind_tags_and_review() {
        let conn = temp_db();
        a_book(&conn);
        let h = a_card(&conn, "epubcfi(/6/4!/4/2,/1:0,/1:5)", "solitary as an oyster", Some("cold"));
        let v = hl_json(&h);
        assert_eq!((v["kind"].as_str(), v["tags"].clone(), v["reviewAt"].clone(), v["reviewOut"].as_bool()), (Some("idea"), json!(["cold"]), Value::Null, Some(false)));
        assert_eq!(v["uuid"], json!(h.uuid));
        assert_eq!(tags_in(&json!({ "tags": ["#A", "b"] })).map(|t| notes::norm_tags(&t)).as_deref(), Some("a b"));
        assert_eq!(review_in(&json!({ "reviewAt": null })), (Some(None), None));
        assert_eq!(review_in(&json!({ "reviewAt": 5, "reviewOut": true })), (Some(Some(5)), Some(true)));
        assert_eq!(review_in(&json!({})), (None, None));
    }

    #[test]
    fn own_note_answers_in_the_annotations_shape() {
        let conn = temp_db();
        a_book(&conn);
        let own = notes::add(&conn, &notes::NewNote { book_id: 1, note: "My thought".into(), chapter: Some("I".into()), uuid: Some("phone-2".into()), ..Default::default() }).unwrap();
        let v = note_annot_json(&own);
        // ISO text times and chapterTitle, like hl_json, so phones that read annotations can read it
        assert!(v["createdAt"].is_string() && v["updatedAt"].is_string(), "{v}");
        assert_eq!((v["chapterTitle"].as_str(), v["uuid"].as_str(), v["text"].as_str(), v["note"].as_str()), (Some("I"), Some("phone-2"), Some(""), Some("My thought")));
        let a: std::collections::BTreeSet<String> = v.as_object().unwrap().keys().cloned().collect();
        let h = a_card(&conn, "epubcfi(/6/4!/4/2,/1:0,/1:5)", "solitary as an oyster", None);
        let b: std::collections::BTreeSet<String> = hl_json(&h).as_object().unwrap().keys().cloned().collect();
        assert_eq!(a, b);
    }

    #[test]
    fn notes_since_then_changed_and_gone() {
        let conn = temp_db();
        a_book(&conn);
        let a = a_card(&conn, "epubcfi(/6/4!/4/2,/1:0,/1:5)", "solitary as an oyster", None);
        let b = a_card(&conn, "epubcfi(/6/4!/4/4,/1:0,/1:5)", "bah", None);
        let own = notes::add(&conn, &notes::NewNote { book_id: 1, note: "My thought".into(), uuid: Some("phone-1".into()), ..Default::default() }).unwrap();
        let first = body(notes_since(&conn, 0));
        assert_eq!(first["notes"].as_array().unwrap().len(), 3);
        assert_eq!(first["gone"], json!([]));
        assert_eq!(first["kinds"].as_array().unwrap().len(), 6);
        let n = first["notes"].as_array().unwrap().iter().find(|n| n["uuid"] == "phone-1").unwrap().clone();
        let keys: std::collections::BTreeSet<String> = n.as_object().unwrap().keys().cloned().collect();
        for k in ["uuid", "bookId", "kind", "tags", "text", "note", "chapter", "page", "fraction", "cfi", "createdAt", "updatedAt", "reviewAt", "reviewOut"] {
            assert!(keys.contains(k), "{k}");
        }
        assert_eq!((n["text"].as_str(), n["note"].as_str(), n["kind"].as_str()), (Some(""), Some("My thought"), Some("idea")));
        let at = first["at"].as_i64().unwrap();
        // nothing since: nothing (the 2 s overlap aside, the cards are put in the past)
        conn.execute("UPDATE highlights SET created_at = 1, updated_at = 1, changed_at = 0", []).unwrap();
        assert_eq!(body(notes_since(&conn, at))["notes"], json!([]));
        // a change and a removal
        let changed = change_note_in(&conn, &a.uuid, &json!({ "kind": "q", "tags": "#why #cold", "reviewAt": 77, "reviewOut": false })).ok().unwrap();
        assert_eq!((changed.kind.as_str(), changed.tags.clone(), changed.review_at), ("q", vec!["why".to_string(), "cold".to_string()], Some(77)));
        highlights::remove(&conn, b.id).unwrap();
        let next = body(notes_since(&conn, at));
        assert_eq!(next["notes"].as_array().unwrap().iter().map(|n| n["uuid"].clone()).collect::<Vec<_>>(), vec![json!(a.uuid)]);
        assert_eq!(next["gone"], json!([b.uuid]));
        // his note, then Let it go
        let n2 = change_note_in(&conn, &own.uuid, &json!({ "note": "Changed my mind", "reviewOut": true })).ok().unwrap();
        assert_eq!((n2.note.as_deref(), n2.review_out), (Some("Changed my mind"), true));
        // a kind by its name is that kind; a kind he doesn't have is left out (the card keeps its own, the rest lands)
        let by_name = change_note_in(&conn, &a.uuid, &json!({ "kind": "Interpretation" })).ok().unwrap();
        assert_eq!(by_name.kind.as_str(), "interp");
        let unknown = change_note_in(&conn, &a.uuid, &json!({ "kind": "zzz", "tags": "#kept" })).ok().unwrap();
        assert_eq!((unknown.kind.as_str(), unknown.tags.clone()), ("interp", vec!["kept".to_string()]));
        // a card that isn't there
        assert_eq!(change_note_in(&conn, "nope", &json!({})).err().map(|r| r.status), Some(404));
        // the peek of a card whose book file isn't there: the passage alone; an unknown card: 404
        let p = body(peek_reply(peek_ask_of(&conn, &a.uuid)));
        assert_eq!((p["para"].as_str(), p["hidden"].as_bool(), p["chapter"].as_str()), (Some("solitary as an oyster"), Some(false), Some("Stave One")));
        assert_eq!(peek_reply(peek_ask_of(&conn, "nope")).status, 404);
    }

    #[test]
    fn the_journal_answer_has_its_shape() {
        let conn = temp_db();
        a_book(&conn);
        let v = body(journal_reply(&conn, 28, "nonsense", NOW));
        assert_eq!(v["days"].as_array().unwrap().len(), 28);
        assert_eq!(v["period"], "month");
        let keys: std::collections::BTreeSet<String> = v["days"][0].as_object().unwrap().keys().cloned().collect();
        let want: std::collections::BTreeSet<String> = [
            "day", "seconds", "pcSeconds", "deviceSeconds", "pages", "sittings", "books", "notes", "noteUuids", "kept", "highlights", "words",
        ]
        .iter()
        .map(|s| s.to_string())
        .collect();
        assert_eq!(keys, want);
        assert_eq!(v["books"], json!([]));
        assert_eq!(body(journal_reply(&conn, 9999, "all", NOW))["days"].as_array().unwrap().len(), 400);
    }

    #[test]
    fn a_phones_last_call_alone_keeps_homes_tag() {
        let conn = temp_db();
        let token = pair::new_token();
        pair::add_device(&conn, "dev-1", "Galaxy", &token, NOW).unwrap();
        let Some(Body::Tagged { v, tag }) = dashboard_reply(&conn, None, NOW).body else { panic!("tagged") };
        assert_eq!(v["devices"][1]["name"], "Galaxy");
        paired(&conn, Some(&format!("Bearer {token}")), NOW + 500).unwrap();
        assert_eq!(dashboard_reply(&conn, Some(&tag), NOW + 1000).status, 304);
    }

    #[test]
    fn bookmark_places_map_both_ways() {
        assert_eq!(bm_place_out("pdf", "page:12"), (None, Some(12)));
        assert_eq!(bm_place_out("cbz", "page:3"), (Some("3".into()), None));
        assert_eq!(bm_place_out("epub", "epubcfi(/6/4)"), (Some("epubcfi(/6/4)".into()), None));
        assert_eq!(bm_place_in("pdf", None, Some(12)).as_deref(), Some("page:12"));
        assert_eq!(bm_place_in("cbz", Some("3"), None).as_deref(), Some("page:3"));
        assert_eq!(bm_place_in("epub", Some("epubcfi(/6/4)"), None).as_deref(), Some("epubcfi(/6/4)"));
        assert_eq!(bm_place_in("epub", None, None), None);
    }
}
