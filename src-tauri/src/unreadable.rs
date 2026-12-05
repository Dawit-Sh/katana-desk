//! Why a book's file can't be read, in words a person can act on: the drive isn't connected, a folder or the file
//! is gone, Windows won't open it, or it's empty. The reader (and a phone reading through this PC) says this
//! instead of a bare "404" or "Something went wrong".
use std::io::ErrorKind;
use std::path::{Component, Path, Prefix};

const RECHECK: &str = "If it was moved, Katana finds it in its new place once the folders are checked again \
                       (Local, the \"Folders up to date\" button).";

/// None = the file is there and opens, so what went wrong is inside the file (the reader's own error stands).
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
            Ok(_) => None,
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
        fs::write(&good, b"PK\x03\x04 not empty").unwrap();
        let empty = shelf.join("empty.epub");
        fs::write(&empty, b"").unwrap();

        assert_eq!(why_unreadable(good.to_str().unwrap()), None);
        let m = why_unreadable(empty.to_str().unwrap()).unwrap();
        assert!(m.contains("empty.epub is empty (0 bytes)"), "{m}");
        let m = why_unreadable(shelf.join("gone.epub").to_str().unwrap()).unwrap();
        assert!(m.starts_with("gone.epub isn't in ") && m.contains("Shelf any more"), "{m}");
        let m = why_unreadable(base.join("Old shelf").join("Inner").join("x.epub").to_str().unwrap()).unwrap();
        assert!(m.starts_with("The folder \"Old shelf\" isn't in "), "{m}");
        // a drive letter that isn't there (the test looks for a free one)
        if let Some(l) = ('G'..='Z').rev().find(|l| !std::path::Path::new(&format!("{l}:\\")).exists()) {
            let m = why_unreadable(&format!("{l}:\\Books\\x.epub")).unwrap();
            assert!(m.starts_with(&format!("Drive {l}: isn't connected")), "{m}");
        }
        let m = why_unreadable(shelf.to_str().unwrap()).unwrap();
        assert!(m.ends_with("is a folder, not a book file."), "{m}");
        // the test's two small files stay in the temp folder (reused by the next run; nothing is deleted)
    }
}
