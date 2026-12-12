//! Why a book's file can't be read, in words a person can act on: the drive isn't connected, a folder or the file
//! is gone, Windows won't open it, it's empty, or it's an unfinished download. The reader (and a phone reading
//! through this PC) says this instead of a bare "404" or "Something went wrong".
use std::io::{ErrorKind, Read, Seek, SeekFrom};
use std::path::{Component, Path, Prefix};

const RECHECK: &str = "If it was moved, Katana finds it in its new place once the folders are checked again \
                       (Local, the \"Folders up to date\" button).";

/// None = the file is there, opens and looks whole, so what went wrong is inside the file (the reader's own error
/// stands).
pub fn why_unreadable(path: &str) -> Option<String> {
    let p = Path::new(path);
    let name = p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| path.to_string());
    // Windows refuses to open a folder as a file ("access denied"), so it's named before the open
    if p.is_dir() {
        return Some(format!("{path} is a folder, not a book file."));
    }
    match std::fs::File::open(p) {
        Ok(f) => match f.metadata() {
            Ok(m) if m.len() == 0 => {
                Some(format!("{name} is empty (0 bytes), so there's nothing to read. Put a good copy of the book in its place."))
            }
            Ok(_) => unfinished(path),
            Err(e) => Some(format!("Windows found {name} but couldn't read it ({e}).")),
        },
        Err(e) => Some(match drive_gone(p) {
            Some(msg) => msg,
            None if p.exists() => match e.kind() {
                ErrorKind::PermissionDenied => format!(
                    "Windows won't let Katana open {name}. Another program may have it open, or its permissions block it. \
                     Close the other program and try again."
                ),
                _ => format!("Windows couldn't open {name} ({e})."),
            },
            None => missing(p, &name),
        }),
    }
}

/// How much of each end of a file is looked at for an unfinished download.
const ENDS: u64 = 64 * 1024;
/// A ZIP's end record (the directory every ZIP ends with points from it) is in its last 22 bytes, or up to 64 KB
/// before them when the ZIP has a comment.
const ZIP_END_REACH: u64 = ENDS + 22;

/// A book file a download didn't finish, in the reader's words: a download program makes the file its full size
/// first and fills it in as the parts come, so the parts that never came stay zeros. Its first or last 64 KB are all
/// zero, or it is a ZIP (CBZ, EPUB) that stops before the directory every ZIP ends with. None = it looks whole.
pub fn unfinished(path: &str) -> Option<String> {
    let p = Path::new(path);
    let name = p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| path.to_string());
    let mut f = std::fs::File::open(p).ok()?;
    let len = f.metadata().ok()?.len();
    if len == 0 {
        return None;
    }
    let mut head = vec![0u8; len.min(ENDS) as usize];
    f.read_exact(&mut head).ok()?;
    let tail_len = len.min(ZIP_END_REACH);
    f.seek(SeekFrom::Start(len - tail_len)).ok()?;
    let mut tail = vec![0u8; tail_len as usize];
    f.read_exact(&mut tail).ok()?;
    let part = missing_part(&head, &tail)?;
    Some(format!("{name} looks like an unfinished download: {part}. Download it again."))
}

/// What an unfinished download left out, from the file's first bytes ([head]) and last ones ([tail]).
fn missing_part(head: &[u8], tail: &[u8]) -> Option<&'static str> {
    if head.iter().all(|&b| b == 0) {
        return Some("its start is empty");
    }
    if tail.iter().all(|&b| b == 0) {
        return Some("its end is empty");
    }
    if head.starts_with(b"PK\x03\x04") && !tail.windows(4).any(|w| w == b"PK\x05\x06") {
        return Some("its end is missing");
    }
    None
}

/// The drive (or network share) the book is on isn't there.
fn drive_gone(p: &Path) -> Option<String> {
    let Some(Component::Prefix(pre)) = p.components().next() else { return None };
    let root = pre.as_os_str().to_string_lossy().to_string();
    if Path::new(&format!("{root}\\")).exists() {
        return None;
    }
    Some(match pre.kind() {
        Prefix::Disk(_) | Prefix::VerbatimDisk(_) => format!(
            "Drive {root} isn't connected, and this book is on it. Plug the drive in (or turn it on), then open the book again."
        ),
        _ => format!("The network folder {root} can't be reached, and this book is on it. Check the connection, then try again."),
    })
}

/// The file isn't there: say which folder went, or that the file left its folder.
fn missing(p: &Path, name: &str) -> String {
    let parent = p.parent();
    if let Some(dir) = parent.filter(|d| d.exists()) {
        return format!("{name} isn't in {} any more. It may have been moved, renamed or deleted. {RECHECK}", dir.display());
    }
    // the deepest folder that's still there, and the first one under it that isn't
    let mut gone = parent;
    while let Some(d) = gone {
        match d.parent() {
            Some(up) if !up.exists() => gone = Some(up),
            _ => break,
        }
    }
    match gone.and_then(|g| Some((g.file_name()?.to_string_lossy().to_string(), g.parent()?))) {
        Some((folder, up)) => format!(
            "The folder \"{folder}\" isn't in {} any more, so {name} can't be found. It may have been moved or renamed. {RECHECK}",
            up.display()
        ),
        None => format!("{name} can't be found. {RECHECK}"),
    }
}

#[cfg(test)]
mod tests {
    use super::why_unreadable;
    use std::fs;

    #[test]
    fn says_what_went() {
        let base = std::env::temp_dir().join("katana-unreadable-test");
        let shelf = base.join("Shelf");
        fs::create_dir_all(&shelf).unwrap();
        let good = shelf.join("good.epub");
        // a ZIP's start and its end record (with the directory it points at): a whole file to the check
        fs::write(&good, b"PK\x03\x04 not empty PK\x05\x06\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0").unwrap();
        let empty = shelf.join("empty.epub");
        fs::write(&empty, b"").unwrap();

        assert_eq!(why_unreadable(good.to_str().unwrap()), None);
        let m = why_unreadable(empty.to_str().unwrap()).unwrap();
        assert!(m.contains("empty.epub is empty (0 bytes)"), "{m}");
        let m = why_unreadable(shelf.join("gone.epub").to_str().unwrap()).unwrap();
        assert!(m.starts_with("gone.epub isn't in ") && m.contains("Shelf any more"), "{m}");
        let m = why_unreadable(base.join("Old shelf").join("Inner").join("x.epub").to_str().unwrap()).unwrap();
        assert!(m.starts_with("The folder \"Old shelf\" isn't in "), "{m}");
        // a drive letter that isn't there (the test looks for a free one); drive letters are Windows' only
        if let Some(l) = ('G'..='Z').rev().find(|l| cfg!(windows) && !std::path::Path::new(&format!("{l}:\\")).exists()) {
            let m = why_unreadable(&format!("{l}:\\Books\\x.epub")).unwrap();
            assert!(m.starts_with(&format!("Drive {l}: isn't connected")), "{m}");
        }
        let m = why_unreadable(shelf.to_str().unwrap()).unwrap();
        assert!(m.ends_with("is a folder, not a book file."), "{m}");
        // the test's two small files stay in the temp folder (reused by the next run; nothing is deleted)
    }

    /// A download program makes the file its full size first: the parts that never came are zeros.
    #[test]
    fn an_unfinished_download_says_so() {
        let shelf = std::env::temp_dir().join("katana-unreadable-test").join("Unfinished");
        fs::create_dir_all(&shelf).unwrap();
        let page = |n: usize| (0..n).map(|i| (i % 251 + 1) as u8).collect::<Vec<u8>>();
        let zip_end = b"PK\x05\x06\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0".to_vec();

        // the end never came: a CBZ's last 100 KB are zeros
        let end_zero = shelf.join("end.cbz");
        fs::write(&end_zero, [b"PK\x03\x04".to_vec(), page(200_000), vec![0; 100_000]].concat()).unwrap();
        assert_eq!(
            why_unreadable(end_zero.to_str().unwrap()).as_deref(),
            Some("end.cbz looks like an unfinished download: its end is empty. Download it again.")
        );
        // the start never came (the Usagi CBZs: zeros up to the last pieces)
        let start_zero = shelf.join("start.cbr");
        fs::write(&start_zero, [vec![0; 300_000], page(50_000)].concat()).unwrap();
        assert_eq!(
            why_unreadable(start_zero.to_str().unwrap()).as_deref(),
            Some("start.cbr looks like an unfinished download: its start is empty. Download it again.")
        );
        // a small file of nothing but zeros
        let zeros = shelf.join("zeros.pdf");
        fs::write(&zeros, vec![0; 3_000]).unwrap();
        assert!(why_unreadable(zeros.to_str().unwrap()).unwrap().contains("its start is empty"));
        // a ZIP cut short before its directory
        let cut = shelf.join("cut.epub");
        fs::write(&cut, [b"PK\x03\x04".to_vec(), page(90_000)].concat()).unwrap();
        assert_eq!(
            why_unreadable(cut.to_str().unwrap()).as_deref(),
            Some("cut.epub looks like an unfinished download: its end is missing. Download it again.")
        );
        // whole files: a ZIP with its end record, a PDF, a RAR (zeros inside a file are fine)
        let whole_zip = shelf.join("whole.cbz");
        fs::write(&whole_zip, [b"PK\x03\x04".to_vec(), page(70_000), vec![0; 70_000], page(10), zip_end].concat()).unwrap();
        assert_eq!(why_unreadable(whole_zip.to_str().unwrap()), None);
        let pdf = shelf.join("whole.pdf");
        fs::write(&pdf, [b"%PDF-1.7\n".to_vec(), page(80_000), b"\n%%EOF\n".to_vec()].concat()).unwrap();
        assert_eq!(why_unreadable(pdf.to_str().unwrap()), None);
        let rar = shelf.join("whole.cbr");
        fs::write(&rar, [b"Rar!\x1a\x07\x01\x00".to_vec(), page(5_000)].concat()).unwrap();
        assert_eq!(why_unreadable(rar.to_str().unwrap()), None);
        // the test's files stay in the temp folder (rewritten by the next run; nothing is deleted)
    }

    /// Run with KATANA_UNFINISHED_TEST=<a copy of an unfinished download>: its words.
    #[test]
    fn a_real_unfinished_download_says_so() {
        let Ok(p) = std::env::var("KATANA_UNFINISHED_TEST") else { return };
        let m = why_unreadable(&p).expect("an unfinished download has words");
        eprintln!("{m}");
        assert!(m.contains("looks like an unfinished download"), "{m}");
    }
}
