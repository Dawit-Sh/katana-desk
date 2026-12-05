//! Books read as pages: DjVu (DjVuLibre, built from source by build.rs) and comics (CBZ, CBR, CBT and CB7).
//! PDFs are drawn in the page by PDF.js; their covers come back from there (`pdf_cover`).
//!
//! Pages are served to the reader as `kpage://localhost/<book id>/<page index>?w=<width>`:
//! a DjVu page is drawn at that width (grey PNG for black-and-white pages, JPEG for the rest), a comic
//! page is its own picture from the archive, unchanged.

use crate::{db, library::Library, meta};
use serde::Serialize;
use std::collections::HashMap;
use std::ffi::{c_char, c_int, CStr, CString};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use tauri::http::{header, Request, Response, StatusCode};
use tauri::{AppHandle, Manager, UriSchemeContext, UriSchemeResponder, Wry};

// ---------- DjVuLibre ----------

#[repr(C)]
struct KDjvu {
    _p: [u8; 0],
}

extern "C" {
    fn kdjvu_open(path: *const c_char, err: *mut c_char, errlen: c_int) -> *mut KDjvu;
    fn kdjvu_page_count(h: *mut KDjvu) -> c_int;
    fn kdjvu_page_info(h: *mut KDjvu, page: c_int, w: *mut c_int, ht: *mut c_int, dpi: *mut c_int) -> c_int;
    fn kdjvu_render(
        h: *mut KDjvu,
        page: c_int,
        w: c_int,
        ht: c_int,
        allow_grey: c_int,
        pixels: *mut u8,
        len: usize,
        err: *mut c_char,
        errlen: c_int,
    ) -> c_int;
    fn kdjvu_page_text(h: *mut KDjvu, page: c_int) -> *mut c_char;
    fn kdjvu_outline(h: *mut KDjvu) -> *mut c_char;
    fn kdjvu_free(s: *mut c_char);
    fn kdjvu_close(h: *mut KDjvu);
}

/// One open DjVu document. Calls on it are serialized by the Mutex it lives in.
pub struct Djvu {
    h: *mut KDjvu,
    pub pages: i32,
}

// The handle is only ever used under its Mutex.
unsafe impl Send for Djvu {}

impl Drop for Djvu {
    fn drop(&mut self) {
        unsafe { kdjvu_close(self.h) }
    }
}

fn take_string(p: *mut c_char) -> Option<String> {
    if p.is_null() {
        return None;
    }
    let s = unsafe { CStr::from_ptr(p) }.to_string_lossy().into_owned();
    unsafe { kdjvu_free(p) };
    Some(s)
}

impl Djvu {
    pub fn open(path: &Path) -> Result<Djvu, String> {
        let c = CString::new(path.to_string_lossy().as_bytes()).map_err(|_| "The path has a NUL byte".to_string())?;
        let mut err = vec![0 as c_char; 512];
        let h = unsafe { kdjvu_open(c.as_ptr(), err.as_mut_ptr(), err.len() as c_int) };
        if h.is_null() {
            let msg = unsafe { CStr::from_ptr(err.as_ptr()) }.to_string_lossy().into_owned();
            return Err(if msg.is_empty() { "This DjVu file couldn't be opened.".into() } else { msg });
        }
        let pages = unsafe { kdjvu_page_count(h) };
        Ok(Djvu { h, pages })
    }

    /// Width, height (with the page's own rotation) and dpi.
    pub fn page_info(&self, page: i32) -> Option<(i32, i32, i32)> {
        let (mut w, mut h, mut d) = (0, 0, 0);
        let ok = unsafe { kdjvu_page_info(self.h, page, &mut w, &mut h, &mut d) };
        (ok == 1).then_some((w, h, d))
    }

    /// The page drawn at `width` px wide, as an image file's bytes and its type.
    pub fn render(&self, page: i32, width: u32, allow_grey: bool) -> Result<(Vec<u8>, &'static str), String> {
        let (pw, ph, _) = self.page_info(page).ok_or("This page couldn't be read.")?;
        let width = width.clamp(16, 6000);
        let height = ((ph as f64) * (width as f64) / (pw.max(1) as f64)).round().max(1.0) as u32;
        let mut buf = vec![0u8; (width as usize) * (height as usize) * 3];
        let mut err = vec![0 as c_char; 512];
        let kind = unsafe {
            kdjvu_render(
                self.h,
                page,
                width as c_int,
                height as c_int,
                allow_grey as c_int,
                buf.as_mut_ptr(),
                buf.len(),
                err.as_mut_ptr(),
                err.len() as c_int,
            )
        };
        if kind == 0 {
            let msg = unsafe { CStr::from_ptr(err.as_ptr()) }.to_string_lossy().into_owned();
            return Err(if msg.is_empty() { "This page couldn't be drawn.".into() } else { msg });
        }
        let mut out = Vec::new();
        if kind == 2 || kind == -1 {
            buf.truncate((width as usize) * (height as usize));
            let img = image::GrayImage::from_raw(width, height, buf).ok_or("bad page size")?;
            let enc = image::codecs::png::PngEncoder::new_with_quality(
                &mut out,
                image::codecs::png::CompressionType::Fast,
                image::codecs::png::FilterType::Sub,
            );
            img.write_with_encoder(enc).map_err(|e| e.to_string())?;
            Ok((out, "image/png"))
        } else {
            let img = image::RgbImage::from_raw(width, height, buf).ok_or("bad page size")?;
            let mut enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 90);
            enc.encode_image(&img).map_err(|e| e.to_string())?;
            Ok((out, "image/jpeg"))
        }
    }

    pub fn text(&self, page: i32) -> Option<serde_json::Value> {
        take_string(unsafe { kdjvu_page_text(self.h, page) }).and_then(|s| serde_json::from_str(&s).ok())
    }

    pub fn outline(&self) -> serde_json::Value {
        take_string(unsafe { kdjvu_outline(self.h) })
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or(serde_json::json!([]))
    }
}

/// Open DjVu documents: two lanes per book (the page you read and the thumbnails), so one never
/// waits for the other; the four most recently used books stay open.
type Lane = Arc<Mutex<Djvu>>;
fn open_docs() -> &'static Mutex<Vec<((i64, u8), Lane)>> {
    static D: OnceLock<Mutex<Vec<((i64, u8), Lane)>>> = OnceLock::new();
    D.get_or_init(Default::default)
}

fn djvu_doc(path: &Path, id: i64, lane: u8) -> Result<Lane, String> {
    {
        let mut docs = open_docs().lock().unwrap();
        if let Some(i) = docs.iter().position(|(k, _)| *k == (id, lane)) {
            let d = docs.remove(i);
            let l = d.1.clone();
            docs.push(d);
            return Ok(l);
        }
    }
    let d = Arc::new(Mutex::new(Djvu::open(path)?));
    let mut docs = open_docs().lock().unwrap();
    docs.push(((id, lane), d.clone()));
    while docs.len() > 8 {
        docs.remove(0);
    }
    Ok(d)
}

// ---------- comics ----------

/// Picture types counted as pages (the union of Kavita's and Grimmory's, as on Android).
const PAGE_EXT: &[&str] = &["jpg", "jpeg", "png", "webp", "gif", "avif", "bmp"];

fn is_page_name(name: &str) -> bool {
    let n = name.replace('\\', "/");
    if n.split('/').any(|part| part == "__MACOSX" || part.starts_with('.')) {
        return false;
    }
    let l = n.to_lowercase();
    l.rsplit_once('.').map_or(false, |(_, e)| PAGE_EXT.contains(&e))
}

/// Natural order ("page 2" before "page 10"), the one Grimmory and Katana use for comic pages.
pub fn natural_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    fn tokens(s: &str) -> Vec<Result<u128, String>> {
        let mut out = vec![];
        let mut cur = String::new();
        let mut digits = false;
        for c in s.to_lowercase().chars() {
            let d = c.is_ascii_digit();
            if !cur.is_empty() && d != digits {
                out.push(if digits { cur.parse::<u128>().map_err(|_| cur.clone()) } else { Err(cur.clone()) });
                cur.clear();
            }
            digits = d;
            cur.push(c);
        }
        if !cur.is_empty() {
            out.push(if digits { cur.parse::<u128>().map_err(|_| cur.clone()) } else { Err(cur) });
        }
        out
    }
    let (ta, tb) = (tokens(a), tokens(b));
    for (x, y) in ta.iter().zip(tb.iter()) {
        let o = match (x, y) {
            (Ok(p), Ok(q)) => p.cmp(q),
            (Ok(_), Err(_)) => std::cmp::Ordering::Less,
            (Err(_), Ok(_)) => std::cmp::Ordering::Greater,
            (Err(p), Err(q)) => p.cmp(q),
        };
        if o != std::cmp::Ordering::Equal {
            return o;
        }
    }
    ta.len().cmp(&tb.len())
}

/// Where a comic's pages are read from.
#[derive(Clone)]
enum Comic {
    /// a ZIP (any CBZ, and a CBR that is really a ZIP): entry names in page order
    Zip { path: PathBuf, names: Vec<String> },
    /// a RAR, TAR or 7z, unpacked once into a folder: files in page order
    Dir { files: Vec<PathBuf> },
}

impl Comic {
    fn len(&self) -> usize {
        match self {
            Comic::Zip { names, .. } => names.len(),
            Comic::Dir { files } => files.len(),
        }
    }
    fn page(&self, i: usize) -> Option<(Vec<u8>, String)> {
        match self {
            Comic::Zip { path, names } => {
                let name = names.get(i)?;
                let mut z = zip::ZipArchive::new(std::fs::File::open(path).ok()?).ok()?;
                let mut f = z.by_name(name).ok()?;
                let mut out = Vec::with_capacity(f.size() as usize);
                f.read_to_end(&mut out).ok()?;
                Some((out, name.clone()))
            }
            Comic::Dir { files } => {
                let p = files.get(i)?;
                Some((std::fs::read(p).ok()?, p.to_string_lossy().into_owned()))
            }
        }
    }
}

fn is_zip(path: &Path) -> bool {
    let mut b = [0u8; 4];
    std::fs::File::open(path).and_then(|mut f| f.read_exact(&mut b)).is_ok() && &b == b"PK\x03\x04"
}

fn zip_pages(path: &Path) -> Result<Comic, String> {
    let z = zip::ZipArchive::new(std::fs::File::open(path).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    let mut names: Vec<String> = z.file_names().filter(|n| is_page_name(n)).map(String::from).collect();
    names.sort_by(|a, b| natural_cmp(a, b));
    Ok(Comic::Zip { path: path.to_path_buf(), names })
}

/// 7-Zip's 7z.exe where its installer puts it, then on PATH (Windows).
#[cfg(windows)]
fn seven_zips() -> Vec<PathBuf> {
    let mut v: Vec<PathBuf> = [r"C:\Program Files\7-Zip\7z.exe", r"C:\Program Files (x86)\7-Zip\7z.exe"].iter().map(PathBuf::from).collect();
    if let Some(dirs) = std::env::var_os("PATH") {
        v.extend(std::env::split_paths(&dirs).map(|d| d.join("7z.exe")));
    }
    v
}

/// The programs that can unpack a comic that isn't a ZIP (a RAR, a TAR or a 7z), tried in turn: bsdtar (Windows'
/// own tar.exe is bsdtar with libarchive, which reads RAR, TAR and 7z; on Linux the libarchive-tools package), then
/// 7-Zip (and on Linux unrar and unar). 7-Zip is used only when it's installed: it isn't shipped with Katana Desk
/// (UnRAR's license, which its RAR code is under, doesn't go with the GPL).
fn unpack_archive(path: &Path, into: &Path) -> Result<(), String> {
    use std::process::Command;
    let _ = std::fs::create_dir_all(into);
    let mut tries: Vec<(PathBuf, Vec<std::ffi::OsString>)> = vec![];
    let p = path.as_os_str().to_os_string();
    let d = into.as_os_str().to_os_string();
    #[cfg(windows)]
    {
        let sys = std::env::var_os("SystemRoot").map(PathBuf::from).unwrap_or_else(|| PathBuf::from(r"C:\Windows"));
        tries.push((sys.join("System32").join("tar.exe"), vec!["-xf".into(), p.clone(), "-C".into(), d.clone()]));
        for seven in seven_zips().into_iter().filter(|s| s.is_file()) {
            let mut out = std::ffi::OsString::from("-o");
            out.push(&d);
            tries.push((seven, vec!["x".into(), "-y".into(), "-p-".into(), out, p.clone()]));
        }
    }
    #[cfg(not(windows))]
    {
        tries.push((PathBuf::from("bsdtar"), vec!["-xf".into(), p.clone(), "-C".into(), d.clone()]));
        let mut into_slash = d.clone();
        into_slash.push("/");
        tries.push((PathBuf::from("unrar"), vec!["x".into(), "-o+".into(), "-idq".into(), p.clone(), into_slash]));
        let mut out = std::ffi::OsString::from("-o");
        out.push(&d);
        tries.push((PathBuf::from("7z"), vec!["x".into(), "-y".into(), out, p.clone()]));
        tries.push((PathBuf::from("unar"), vec!["-q".into(), "-f".into(), "-o".into(), d.clone(), p.clone()]));
    }
    for (exe, args) in tries {
        let mut cmd = Command::new(&exe);
        cmd.args(&args).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000); // no console window
        }
        if let Ok(st) = cmd.status() {
            if st.success() {
                return Ok(());
            }
        }
    }
    Err(unpack_words(path))
}

/// What a comic archive is, from its first bytes.
#[derive(Debug, PartialEq)]
enum Packed {
    /// RAR 1.5 to 4.x: `solid` (one stream for every file), `old` (its first packed file needs RAR 1.5-2.0's
    /// unpacking, older than RAR 2.9's)
    Rar4 { solid: bool, old: bool },
    /// RAR 1.4 or older ("RE~^")
    RarAncient,
    Rar5,
    SevenZip,
    Tar,
    Zip,
    Unknown,
}

fn packed(head: &[u8]) -> Packed {
    if head.starts_with(b"Rar!\x1a\x07\x01\x00") {
        return Packed::Rar5;
    }
    if head.starts_with(b"Rar!\x1a\x07\x00") {
        return rar4(head);
    }
    if head.starts_with(b"RE~^") {
        return Packed::RarAncient;
    }
    if head.starts_with(b"7z\xbc\xaf\x27\x1c") {
        return Packed::SevenZip;
    }
    if head.starts_with(b"PK\x03\x04") {
        return Packed::Zip;
    }
    if head.get(257..262) == Some(&b"ustar"[..]) {
        return Packed::Tar;
    }
    Packed::Unknown
}

/// A RAR 4 archive's main header (solid or not) and its first file's unpacking version, walked block by block.
fn rar4(head: &[u8]) -> Packed {
    let u16_at = |o: usize| head.get(o..o + 2).map(|b| u16::from_le_bytes([b[0], b[1]]) as usize);
    let u32_at = |o: usize| head.get(o..o + 4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as usize);
    let mut solid = false;
    let mut old = false;
    let mut at = 7;
    for _ in 0..64 {
        let (Some(&kind), Some(flags), Some(size)) = (head.get(at + 2), u16_at(at + 3), u16_at(at + 5)) else { break };
        if size < 7 {
            break;
        }
        match kind {
            // the main header: MHD_SOLID
            0x73 => solid = flags & 0x0008 != 0,
            // the first file: its unpacking version (29 = RAR 2.9 / 3.x / 4.x) and method (0x30 = stored, no packing)
            0x74 => {
                let (ver, method) = (head.get(at + 24).copied().unwrap_or(29), head.get(at + 25).copied().unwrap_or(0x30));
                old = ver < 29 && method != 0x30;
                break;
            }
            _ => {}
        }
        // a block with data after its header (LONG_BLOCK) says how much
        let add = if flags & 0x8000 != 0 { u32_at(at + 7).unwrap_or(0) } else { 0 };
        at += size + add;
    }
    Packed::Rar4 { solid, old }
}

/// Why a comic that isn't a ZIP couldn't be unpacked, in words that say what to do.
fn unpack_words(path: &Path) -> String {
    let name = path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| "This comic".into());
    let mut head = vec![0u8; 64 * 1024];
    let n = std::fs::File::open(path).and_then(|mut f| f.read(&mut head)).unwrap_or(0);
    head.truncate(n);
    #[cfg(windows)]
    let (has_7zip, unpacker, get) = (
        seven_zips().iter().any(|s| s.is_file()),
        "Windows' own unpacker",
        "Install 7-Zip (7-zip.org) and open it again: Katana Desk uses 7-Zip by itself when it's installed.",
    );
    #[cfg(not(windows))]
    let (has_7zip, unpacker, get) =
        (false, "bsdtar", "Install unrar or 7-Zip (or libarchive-tools for bsdtar) and open it again.");
    let why = match packed(&head) {
        Packed::RarAncient | Packed::Rar4 { old: true, .. } => "was packed by an old RAR version (1.5 to 2.0)",
        Packed::Rar4 { solid: true, .. } => "is a solid RAR archive",
        Packed::Rar4 { .. } | Packed::Rar5 => "is a RAR archive",
        Packed::SevenZip => return format!("{name} is a 7z archive this PC couldn't unpack: it may be damaged, or locked with a password."),
        Packed::Tar => return format!("{name} is a TAR archive this PC couldn't unpack: it may be damaged."),
        Packed::Zip => return format!("{name} is a ZIP archive this PC couldn't read: it may be damaged."),
        Packed::Unknown => return format!("{name} isn't a comic archive Katana Desk can open (ZIP, RAR, 7z or TAR)."),
    };
    if has_7zip {
        format!("{name} {why}. Neither {unpacker} nor 7-Zip could unpack it: it may be damaged, or locked with a password.")
    } else {
        format!("{name} {why}. {unpacker} couldn't unpack it. {get}")
    }
}

fn dir_pages(dir: &Path) -> Vec<PathBuf> {
    let mut files: Vec<(String, PathBuf)> = walkdir::WalkDir::new(dir)
        .into_iter()
        .flatten()
        .filter(|e| e.file_type().is_file())
        .filter_map(|e| {
            let rel = e.path().strip_prefix(dir).ok()?.to_string_lossy().replace('\\', "/");
            is_page_name(&rel).then(|| (rel, e.path().to_path_buf()))
        })
        .collect();
    files.sort_by(|a, b| natural_cmp(&a.0, &b.0));
    files.into_iter().map(|(_, p)| p).collect()
}

fn comics() -> &'static Mutex<HashMap<i64, Comic>> {
    static C: OnceLock<Mutex<HashMap<i64, Comic>>> = OnceLock::new();
    C.get_or_init(Default::default)
}

fn cache_dir(app: &AppHandle) -> PathBuf {
    app.state::<Library>().covers_dir.parent().map(|p| p.join("comics")).unwrap_or_else(|| PathBuf::from("comics"))
}

/// A comic's pages, opened once per run (a RAR is unpacked into the app's data folder once and kept
/// there while it's the same file).
fn comic(app: &AppHandle, id: i64, path: &Path) -> Result<Comic, String> {
    if let Some(c) = comics().lock().unwrap().get(&id) {
        return Ok(c.clone());
    }
    // one opening at a time: the reader asks for the book and its first pages at once
    static OPENING: Mutex<()> = Mutex::new(());
    let _one = OPENING.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(c) = comics().lock().unwrap().get(&id) {
        return Ok(c.clone());
    }
    // an unfinished download can still list a few pages (its ZIP directory came, its pictures didn't), or unpack to
    // nothing without an error: it says so instead
    if let Some(words) = crate::unreadable::unfinished(&path.to_string_lossy()) {
        return Err(words);
    }
    let c = if is_zip(path) {
        zip_pages(path)?
    } else {
        let md = std::fs::metadata(path).map_err(|e| e.to_string())?;
        let stamp = format!("{}-{}", md.len(), md.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_secs()));
        let root = cache_dir(app);
        let dir = root.join(format!("{id}-{stamp}"));
        if !dir.join(".done").exists() {
            // an older unpacking of this book goes (a half-done one too)
            if let Ok(rd) = std::fs::read_dir(&root) {
                for e in rd.flatten() {
                    if e.file_name().to_string_lossy().starts_with(&format!("{id}-")) {
                        let _ = std::fs::remove_dir_all(e.path());
                    }
                }
            }
            // unpacked beside, then moved into place whole
            let part = root.join(format!("{id}-{stamp}.part"));
            unpack_archive(path, &part)?;
            let _ = std::fs::write(part.join(".done"), b"");
            std::fs::rename(&part, &dir).map_err(|e| e.to_string())?;
        }
        Comic::Dir { files: dir_pages(&dir) }
    };
    if c.len() == 0 {
        return Err("No pictures were found in this comic.".into());
    }
    comics().lock().unwrap().insert(id, c.clone());
    Ok(c)
}

fn mime_of(name: &str) -> &'static str {
    let l = name.to_lowercase();
    match l.rsplit_once('.').map(|x| x.1).unwrap_or("") {
        "png" => "image/png",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "avif" => "image/avif",
        "bmp" => "image/bmp",
        _ => "image/jpeg",
    }
}

// ---------- the reader's calls ----------

fn book_path(app: &AppHandle, id: i64) -> Result<(PathBuf, String), String> {
    let lib = app.state::<Library>();
    let conn = lib.db.0.lock().unwrap();
    let b = db::book(&conn, id).map_err(|e| e.to_string())?.ok_or("This book is gone from the library.")?;
    Ok((PathBuf::from(b.path), b.format))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PageBook {
    /// "djvu" or "comic"
    pub kind: String,
    /// each page's width and height (pixels for DjVu, the picture's for comics: 0 when not known yet)
    pub sizes: Vec<[i32; 2]>,
    /// DjVu's outline: [{t, p, c}]
    pub outline: serde_json::Value,
}

/// Opens a DjVu book or a comic for the reader.
#[tauri::command]
pub async fn page_book(app: AppHandle, id: i64) -> Result<PageBook, String> {
    tauri::async_runtime::spawn_blocking(move || open_page_book(&app, id)).await.map_err(|e| e.to_string())?
}

/// What a book that won't open says: why its file can't be read when that's the reason (the drive isn't connected,
/// it's an unfinished download...), else the reader's own words. A phone reading through this PC gets the same.
fn file_words(path: &Path, err: String) -> String {
    crate::unreadable::why_unreadable(&path.to_string_lossy()).unwrap_or(err)
}

/// A DjVu book's or a comic's pages and outline (the reader's `page_book`, and a phone reading it from here).
pub fn open_page_book(app: &AppHandle, id: i64) -> Result<PageBook, String> {
    let (path, format) = book_path(app, id)?;
    open_pages_of(app, id, &path, &format).map_err(|e| file_words(&path, e))
}

fn open_pages_of(app: &AppHandle, id: i64, path: &Path, format: &str) -> Result<PageBook, String> {
    let path = path.to_path_buf();
    if format == "djvu" {
        let lane = djvu_doc(&path, id, 0)?;
        let d = lane.lock().unwrap();
        let sizes = (0..d.pages).map(|i| d.page_info(i).map_or([0, 0], |(w, h, _)| [w, h])).collect();
        Ok(PageBook { kind: "djvu".into(), sizes, outline: d.outline() })
    } else {
        let c = comic(app, id, &path)?;
        // picture sizes are read from each picture's header (a few bytes), so two-page spreads can
        // tell a wide page from a narrow one
        let sizes = (0..c.len())
            .map(|i| match &c {
                Comic::Dir { files } => image::image_dimensions(&files[i]).map_or([0, 0], |(w, h)| [w as i32, h as i32]),
                Comic::Zip { .. } => [0, 0],
            })
            .collect();
        Ok(PageBook { kind: "comic".into(), sizes, outline: serde_json::json!([]) })
    }
}

/// One page as a picture: a DjVu page drawn at `width`, a comic page as its own picture, unchanged.
/// `thumb`: the thumbnails' lane (so drawing small pages never waits on the page being read).
pub fn page_picture(app: &AppHandle, id: i64, page: usize, width: u32, thumb: bool) -> Result<(Vec<u8>, String), String> {
    let (path, format) = book_path(app, id)?;
    picture_of(app, id, &path, &format, page, width, thumb).map_err(|e| file_words(&path, e))
}

fn picture_of(app: &AppHandle, id: i64, path: &Path, format: &str, page: usize, width: u32, thumb: bool) -> Result<(Vec<u8>, String), String> {
    let path = path.to_path_buf();
    if format == "djvu" {
        let lane = djvu_doc(&path, id, thumb as u8)?;
        let d = lane.lock().unwrap();
        let (b, m) = d.render(page as i32, width, true)?;
        Ok((b, m.to_string()))
    } else {
        let c = comic(app, id, &path)?;
        let (b, name) = c.page(page).ok_or("No such page")?;
        Ok((b, mime_of(&name).to_string()))
    }
}

/// A DjVu page's hidden text (the OCR layer), or null.
#[tauri::command]
pub async fn djvu_text(app: AppHandle, id: i64, page: i32) -> Result<Option<serde_json::Value>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (path, _) = book_path(&app, id)?;
        // search reads every page: it takes the thumbnails' lane, so the page you read stays quick
        let lane = djvu_doc(&path, id, 1)?;
        let d = lane.lock().unwrap();
        Ok(d.text(page))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// The book closed: its documents close too (a RAR stays unpacked for next time).
#[tauri::command]
pub fn page_book_closed(id: i64) {
    open_docs().lock().unwrap().retain(|((b, _), _)| *b != id);
    comics().lock().unwrap().remove(&id);
}

/// A PDF's cover, drawn from its first page by PDF.js in the page.
#[tauri::command]
pub fn pdf_cover(app: AppHandle, id: i64, png: Vec<u8>) -> Result<bool, String> {
    let lib = app.state::<Library>();
    let out = lib.covers_dir.join(format!("{id}.jpg"));
    let ok = !png.is_empty() && meta::save_cover(&png, &out).is_some();
    let conn = lib.db.0.lock().unwrap();
    if ok {
        let _ = db::set_cover(&conn, id, Some(&out.to_string_lossy()));
    }
    let _ = conn.execute("UPDATE books SET cover_tried = 1 WHERE id = ?1", [id]);
    Ok(ok)
}

/// PDFs without a cover that haven't been tried yet: the page draws their first pages.
#[tauri::command]
pub fn pdf_covers_todo(app: AppHandle) -> Vec<(i64, String)> {
    let lib = app.state::<Library>();
    let conn = lib.db.0.lock().unwrap();
    let Ok(mut st) = conn.prepare(
        "SELECT id, path FROM books WHERE format = 'pdf' AND cover IS NULL AND cover_tried = 0 AND missing = 0 ORDER BY opened_at DESC, added_at DESC LIMIT 400",
    ) else {
        return vec![];
    };
    let rows = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?)));
    rows.map(|r| r.flatten().collect()).unwrap_or_default()
}

/// The cover of a DjVu book (its first page) or a comic that isn't a CBZ (its first page), for the library.
pub fn cover_of(path: &Path, format: &str) -> Option<Vec<u8>> {
    match format {
        "djvu" => {
            let d = Djvu::open(path).ok()?;
            let (bytes, _) = d.render(0, 720, false).ok()?;
            Some(bytes)
        }
        "cbr" | "cbt" | "cb7" => {
            if is_zip(path) {
                let c = zip_pages(path).ok()?;
                return c.page(0).map(|x| x.0);
            }
            first_archived_page(path)
        }
        _ => None,
    }
}

/// A RAR, TAR or 7z comic's first page, read without unpacking it all: bsdtar lists it, then writes that one file out.
fn first_archived_page(path: &Path) -> Option<Vec<u8>> {
    use std::process::Command;
    #[cfg(windows)]
    let tar = std::env::var_os("SystemRoot").map(PathBuf::from).unwrap_or_else(|| PathBuf::from(r"C:\Windows")).join("System32").join("tar.exe");
    #[cfg(not(windows))]
    let tar = PathBuf::from("bsdtar");
    let run = |args: &[&std::ffi::OsStr]| {
        let mut cmd = Command::new(&tar);
        cmd.args(args);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }
        cmd.output().ok().filter(|o| o.status.success()).map(|o| o.stdout)
    };
    let list = run(&["-tf".as_ref(), path.as_os_str()])?;
    let mut names: Vec<String> = String::from_utf8_lossy(&list).lines().map(String::from).filter(|n| is_page_name(n)).collect();
    names.sort_by(|a, b| natural_cmp(a, b));
    let first = names.first()?;
    run(&["-xOf".as_ref(), path.as_os_str(), first.as_ref()]).filter(|b| !b.is_empty())
}

/// DjVu books, RAR / TAR / 7z comics and MOBI books found before covers were read for them (or added while a scan ran):
/// their first page becomes the cover, once.
pub fn fill_covers(app: &AppHandle) {
    let lib = app.state::<Library>();
    let todo: Vec<(i64, String, String)> = {
        let conn = lib.db.0.lock().unwrap();
        let Ok(mut st) = conn.prepare(
            "SELECT id, path, format FROM books WHERE format IN ('djvu', 'cbr', 'cbt', 'cb7', 'mobi', 'prc', 'azw3', 'azw') AND cover IS NULL AND cover_tried = 0 AND missing = 0",
        ) else {
            return;
        };
        let rows = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)));
        rows.map(|r| r.flatten().collect()).unwrap_or_default()
    };
    let mut any = false;
    for (id, path, format) in todo {
        let out = lib.covers_dir.join(format!("{id}.jpg"));
        let bytes = match format.as_str() {
            "djvu" | "cbr" | "cbt" | "cb7" => cover_of(Path::new(&path), &format),
            _ => meta::read(Path::new(&path), &format).cover,
        };
        let cover = bytes.and_then(|b| meta::save_cover(&b, &out)).map(|_| out.to_string_lossy().to_string());
        let conn = lib.db.0.lock().unwrap();
        if cover.is_some() {
            any = true;
            let _ = db::set_cover(&conn, id, cover.as_deref());
        }
        let _ = conn.execute("UPDATE books SET cover_tried = 1 WHERE id = ?1", [id]);
    }
    if any {
        use tauri::Emitter;
        let _ = app.emit("library-changed", ());
    }
}

// ---------- the kpage protocol ----------

fn respond(status: StatusCode, body: Vec<u8>, mime: &str) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, mime)
        .header(header::CACHE_CONTROL, "max-age=3600")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .body(body)
        .unwrap()
}

/// `kpage://localhost/<book id>/<page index>?w=<width>&t=1` (t: the thumbnails' lane).
pub fn handle(ctx: UriSchemeContext<'_, Wry>, req: Request<Vec<u8>>, responder: UriSchemeResponder) {
    let app = ctx.app_handle().clone();
    let uri = req.uri().clone();
    std::thread::spawn(move || {
        let mut parts = uri.path().trim_start_matches('/').split('/');
        let id = parts.next().and_then(|x| x.parse::<i64>().ok());
        let page = parts.next().and_then(|x| x.parse::<usize>().ok());
        let q: HashMap<String, String> = uri
            .query()
            .unwrap_or("")
            .split('&')
            .filter_map(|kv| kv.split_once('=').map(|(k, v)| (k.to_string(), v.to_string())))
            .collect();
        let width = q.get("w").and_then(|w| w.parse::<u32>().ok()).unwrap_or(1200);
        let thumb = q.get("t").map_or(false, |t| t == "1");
        let (Some(id), Some(page)) = (id, page) else {
            return responder.respond(respond(StatusCode::NOT_FOUND, vec![], "text/plain"));
        };
        match page_picture(&app, id, page, width, thumb) {
            Ok((b, m)) => responder.respond(respond(StatusCode::OK, b, &m)),
            Err(e) => responder.respond(respond(StatusCode::INTERNAL_SERVER_ERROR, e.into_bytes(), "text/plain")),
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pages_sort_naturally() {
        let mut v = vec!["p10.jpg", "p2.jpg", "p1.jpg", "P3.png", "cover.jpg"];
        v.sort_by(|a, b| natural_cmp(a, b));
        assert_eq!(v, vec!["cover.jpg", "p1.jpg", "p2.jpg", "P3.png", "p10.jpg"]);
    }

    #[test]
    fn page_names_skip_mac_files() {
        assert!(is_page_name("Issue 1/001.jpg"));
        assert!(!is_page_name("__MACOSX/Issue 1/._001.jpg"));
        assert!(!is_page_name("Issue 1/._001.jpg"));
        assert!(!is_page_name("ComicInfo.xml"));
    }

    /// A RAR 4 archive's first bytes: the mark, the main header (solid or not), one file header packed by `ver` with
    /// `method`, then `data`.
    fn rar4_bytes(solid: bool, ver: u8, method: u8, data: &[u8]) -> Vec<u8> {
        let mut b = b"Rar!\x1a\x07\x00".to_vec();
        b.extend([0, 0, 0x73]);
        b.extend((if solid { 0x0008u16 } else { 0 }).to_le_bytes());
        b.extend(13u16.to_le_bytes());
        b.extend([0u8; 6]);
        let name = b"001.jpg";
        b.extend([0, 0, 0x74]);
        b.extend(0x8000u16.to_le_bytes());
        b.extend((32 + name.len() as u16).to_le_bytes());
        b.extend((data.len() as u32).to_le_bytes());
        b.extend((data.len() as u32).to_le_bytes());
        b.push(2);
        b.extend([0u8; 4]);
        b.extend([0u8; 4]);
        b.extend([ver, method]);
        b.extend((name.len() as u16).to_le_bytes());
        b.extend([0x20, 0, 0, 0]);
        b.extend(name);
        b.extend(data);
        b
    }

    #[test]
    fn what_a_comic_archive_is_from_its_first_bytes() {
        assert_eq!(packed(&rar4_bytes(false, 29, 0x33, b"xx")), Packed::Rar4 { solid: false, old: false });
        assert_eq!(packed(&rar4_bytes(true, 29, 0x33, b"xx")), Packed::Rar4 { solid: true, old: false });
        assert_eq!(packed(&rar4_bytes(false, 20, 0x33, b"xx")), Packed::Rar4 { solid: false, old: true });
        assert_eq!(packed(&rar4_bytes(false, 15, 0x35, b"xx")), Packed::Rar4 { solid: false, old: true });
        // stored (not packed) files need no unpacking, whatever version wrote them
        assert_eq!(packed(&rar4_bytes(false, 20, 0x30, b"xx")), Packed::Rar4 { solid: false, old: false });
        assert_eq!(packed(b"RE~^\x00\x00"), Packed::RarAncient);
        assert_eq!(packed(b"Rar!\x1a\x07\x01\x00\x00"), Packed::Rar5);
        assert_eq!(packed(b"7z\xbc\xaf'\x1c\x00\x04"), Packed::SevenZip);
        assert_eq!(packed(b"PK\x03\x04"), Packed::Zip);
        let mut tar = vec![0u8; 512];
        tar[257..262].copy_from_slice(b"ustar");
        assert_eq!(packed(&tar), Packed::Tar);
        assert_eq!(packed(b"%PDF-1.4"), Packed::Unknown);
    }

    /// A fixed folder in the temp folder, written over on each run (left there; nothing is deleted).
    fn shelf() -> PathBuf {
        let d = std::env::temp_dir().join("katana-comic-archive-test");
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    fn png(w: u32, h: u32, shade: u8) -> Vec<u8> {
        let img = image::RgbImage::from_pixel(w, h, image::Rgb([shade, 255 - shade, 90]));
        let mut out = std::io::Cursor::new(Vec::new());
        img.write_to(&mut out, image::ImageFormat::Png).unwrap();
        out.into_inner()
    }

    /// CBT and CB7 comics made by Windows' own tar.exe open the way the reader opens them: unpacked by tar.exe, pages
    /// in natural order, each one a picture, and the first page is the cover.
    #[cfg(windows)]
    #[test]
    fn cbt_and_cb7_comics_open_and_give_a_cover() {
        let d = shelf();
        let pages = d.join("pages");
        std::fs::create_dir_all(&pages).unwrap();
        for (i, (w, shade)) in [(300u32, 10u8), (310, 120), (320, 240)].iter().enumerate() {
            std::fs::write(pages.join(format!("p{}.png", [2, 10, 1][i])), png(*w, 400, *shade)).unwrap();
        }
        let tar = PathBuf::from(std::env::var_os("SystemRoot").unwrap()).join("System32").join("tar.exe");
        for (name, fmt) in [("Katana test.cbt", "ustar"), ("Katana test.cb7", "7zip")] {
            let out = d.join(name);
            let st = std::process::Command::new(&tar)
                .args(["--format", fmt, "-cf"])
                .arg(&out)
                .args(["-C"])
                .arg(&pages)
                .args(["p1.png", "p2.png", "p10.png"])
                .status()
                .unwrap();
            assert!(st.success(), "tar.exe made {name}");
            let kind = if fmt == "ustar" { Packed::Tar } else { Packed::SevenZip };
            let mut head = vec![0u8; 1024];
            let n = std::fs::File::open(&out).unwrap().read(&mut head).unwrap();
            assert_eq!(packed(&head[..n]), kind, "{name}");
            assert!(!is_zip(&out));
            let into = d.join(format!("{name} unpacked"));
            unpack_archive(&out, &into).expect("unpacks");
            let c = Comic::Dir { files: dir_pages(&into) };
            assert_eq!(c.len(), 3, "{name}");
            let widths: Vec<u32> = (0..3).map(|i| image::load_from_memory(&c.page(i).unwrap().0).unwrap().width()).collect();
            // p1 (320), p2 (300), p10 (310): natural order
            assert_eq!(widths, vec![320, 300, 310], "{name}");
            let fmt_name = if fmt == "ustar" { "cbt" } else { "cb7" };
            let cover = cover_of(&out, fmt_name).expect("a cover");
            assert_eq!(image::load_from_memory(&cover).unwrap().width(), 320, "{name}");
        }
    }

    /// An old or solid RAR 4 Windows' own tar.exe can't unpack says what it is and what to do (7-Zip isn't shipped:
    /// UnRAR's license doesn't go with the GPL).
    #[cfg(windows)]
    #[test]
    fn a_rar_windows_cant_unpack_says_why_and_what_to_do() {
        let d = shelf();
        let seven = seven_zips().iter().any(|s| s.is_file());
        for (name, bytes, says) in [
            ("Old RAR.cbr", rar4_bytes(false, 20, 0x33, &[0x5a; 300]), "was packed by an old RAR version (1.5 to 2.0)"),
            ("Solid RAR.cbr", rar4_bytes(true, 29, 0x33, &[0x5a; 300]), "is a solid RAR archive"),
        ] {
            let p = d.join(name);
            std::fs::write(&p, &bytes).unwrap();
            let e = unpack_archive(&p, &d.join(format!("{name} unpacked"))).expect_err("can't unpack");
            assert!(e.starts_with(&format!("{name} {says}.")), "{e}");
            if seven {
                assert!(e.contains("Neither Windows' own unpacker nor 7-Zip"), "{e}");
            } else {
                assert!(e.contains("Windows' own unpacker couldn't unpack it. Install 7-Zip (7-zip.org)"), "{e}");
            }
        }
        let p = d.join("Not a comic.cbt");
        std::fs::write(&p, b"%PDF-1.4 not an archive").unwrap();
        let e = unpack_archive(&p, &d.join("Not a comic unpacked")).expect_err("can't unpack");
        assert_eq!(e, "Not a comic.cbt isn't a comic archive Katana Desk can open (ZIP, RAR, 7z or TAR).");
    }

    /// Run with KATANA_RAR5_TEST=<a RAR5 .cbr file>: unpacks it the way the reader does (Windows' tar.exe) into a
    /// fixed folder in the temp folder (left there; nothing is deleted), then reads its first and last pages.
    #[test]
    fn a_real_rar5_comic_opens() {
        let Ok(p) = std::env::var("KATANA_RAR5_TEST") else { return };
        let path = Path::new(&p);
        let mut sig = [0u8; 8];
        std::fs::File::open(path).unwrap().read_exact(&mut sig).unwrap();
        assert_eq!(&sig, b"Rar!\x1a\x07\x01\x00", "not a RAR5 file");
        assert!(!is_zip(path));
        let into = std::env::temp_dir().join("katana-rar5-test").join(path.file_stem().unwrap());
        let t = std::time::Instant::now();
        unpack_archive(path, &into).expect("unpacks");
        let unpack_ms = t.elapsed().as_millis();
        let c = Comic::Dir { files: dir_pages(&into) };
        assert!(c.len() > 0);
        for i in [0, c.len() - 1] {
            let (bytes, name) = c.page(i).expect("page reads");
            let (w, h) = image::load_from_memory(&bytes).map(|im| (im.width(), im.height())).expect("page decodes");
            eprintln!("page {i}: {name} {w}x{h} {} bytes", bytes.len());
        }
        eprintln!("{} pages, unpacked in {unpack_ms} ms", c.len());
    }

    /// Run with KATANA_DJVU_TEST=<a .djvu file>: opens it, draws page 1, reads its text and outline.
    #[test]
    fn a_real_djvu_opens() {
        let Ok(p) = std::env::var("KATANA_DJVU_TEST") else { return };
        let t = std::time::Instant::now();
        let d = Djvu::open(Path::new(&p)).expect("opens");
        assert!(d.pages > 0);
        let (w, h, dpi) = d.page_info(0).expect("page info");
        let open_ms = t.elapsed().as_millis();
        let t = std::time::Instant::now();
        let (bytes, mime) = d.render(0, 1200, true).expect("draws");
        let draw_ms = t.elapsed().as_millis();
        std::fs::write(std::env::temp_dir().join(format!("kdjvu-p1.{}", if mime == "image/png" { "png" } else { "jpg" })), &bytes).unwrap();
        let text = d.text(10).map(|v| v["text"].as_str().unwrap_or("").chars().take(120).collect::<String>());
        let outline = d.outline();
        eprintln!("pages {} size {w}x{h} dpi {dpi} open {open_ms} ms, draw {draw_ms} ms {} {} bytes; text p11: {:?}; outline items {}",
            d.pages, mime, bytes.len(), text, outline.as_array().map_or(0, |a| a.len()));
    }
}
