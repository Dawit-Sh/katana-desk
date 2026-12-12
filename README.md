<p align="center"><img src="src-tauri/icons/128x128@2x.png" width="96" alt="Katana Desk icon: an ink katana"></p>

<h1 align="center">Katana Desk</h1>

<p align="center">A book reader for your computer that keeps up with your <a href="https://github.com/grimmory-tools/grimmory">Grimmory</a> server.<br>The desktop version of <a href="https://github.com/Dawit-Sh/Katana">Katana</a> (刀). Windows and Linux.</p>

<p align="center"><img src="docs/screenshots/library.jpg" alt="The library: an author's folder as a grid of book covers in a dark window. The sidebar has today's reading and the reading days as a calendar, then Sources, Your reading, Learning (My words, Notes, Journal) and Devices (this PC and a linked phone)"></p>

## What it does

- **Reads pretty much everything:** EPUB, MOBI (and `.prc` files that are MOBI inside), AZW3, FB2, PDF, DjVu and comics (CBZ, CBR, CBT and CB7). A plain `.zip` is added too when it is one book: an EPUB, or a comic made of pictures.
- **A Home page that shows how you read,** in three layouts. Today's goal, a pie of your library (by kind of book, or by the space each format takes), what you kept this month, how much you read on this PC and on your phone, and the book to carry on with. See [Home](#home).
- **Syncs with Grimmory.** Your whole library shows up, books download for offline reading (and pick up where they stopped if the connection drops), and your reading place, highlights and bookmarks go both ways. Read on the PC, then carry on in Katana on your phone, Grimmory's web reader or KOReader.
- **Local folders too.** Point it at the folders where your books already live. It reads them in place, keeps the folder structure, and notices new books by itself.
- **Highlights and notes** in five colours and four styles (highlight, underline, strike, squiggle), in books and PDFs alike, with a marks panel and Markdown export.
- **Offline dictionaries built in.** Double-click any word for its meaning from English Wiktionary and WordNet, save it to My words, and go over your words later as flashcards. Your own StarDict dictionaries work too.
- **Your words as a graph.** My words shows every book with the words you saved from it around it, and words that mean the same joined across books. Zoom from covers to the whole map, hover a word to light up its synonyms, and play back how your words met, in the order you saved them.
- **A reading view that gets out of the way.** Bars fade while you read, panels float or pin to the side, one or two pages or scroll, and a full text panel (fonts, size, spacing, margins, page colours).
- **Notes that are more than highlights.** Give each one a kind (Idea, Inspiration, Interpretation, Question, Fact or Highlight) and #tags, find them again by book, by card or by kind, and get three a day to look at again. You can also write a note with no passage, at a place in the book. See [Notes and Review](#notes-and-review).
- **A Journal** of your reading: a calendar of days with a page for each one, stats for the week, month and year, a table of your books, and an export. See [The Journal](#the-journal).
- **Your whole library on your phone.** Link Katana on your phone and it browses every book on this PC and reads it straight from here, at home over Wi-Fi or anywhere over Tailscale. Your place, notes, words and reading time go both ways. See [Your phone](#your-phone).
- **Ctrl K finds anything:** books, authors, highlights, notes, bookmarks and words, across all your books.
- Eight themes and a sun / moon button for light or dark, your own covers for any book, reading lists, a second window for a second book, a place in the tray and a start with Windows if you want them, and a keyboard map on `?`.

<table>
  <tr>
    <td><img src="docs/screenshots/highlights.jpg" alt="Reading Crime and Punishment in two pages, with yellow highlights and the selection card: Highlight, Note, Copy, Look up and the colour dots"></td>
    <td><img src="docs/screenshots/word-card.jpg" alt="The word card for 'hypochondria', with Wiktionary and WordNet tabs and the sentence from the book"></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/journal-stats.jpg" alt="The Journal's Stats tab for a week: time read, pages, streak and books finished, reading time by day, when you read, the top five books and the hours each month"></td>
    <td><img src="docs/screenshots/settings-paper.jpg" alt="Settings in the light Paper theme, showing the eight themes as little windows"></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/words-graph.jpg" alt="My words as a graph: dreary picked, joined by zigzags to gloomy and dismal from two other books, with its card showing the meaning and the sentence"></td>
    <td><img src="docs/screenshots/words-graph-book.jpg" alt="The graph of one book in the light Paper theme: Crime and Punishment's cover in the middle, its words around it, and the book's card at the side"></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/home-dashboard.jpg" alt="Home in the Overview layout: the week's figures, Continue reading with your days with the book, today's goal, and how much you read on this PC and on a phone"></td>
    <td><img src="docs/screenshots/notes-by-book.jpg" alt="Notes by book: cards grouped under each book's chapters in reading order, each card with its kind and #tags"></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/review.jpg" alt="Review: one note card with Keep and Let it go"></td>
    <td><img src="docs/screenshots/journal-days.jpg" alt="The Journal's Days tab: a four-week calendar and the page for one day, with its timeline, books, kept notes and words"></td>
  </tr>
</table>

The books in the screenshots are public domain, from [Standard Ebooks](https://standardebooks.org) and [Project Gutenberg](https://www.gutenberg.org).

## Home

The first page you see. Press the sun / moon button at the top to switch between light and dark.

<p align="center"><img src="docs/screenshots/home-dashboard.jpg" alt="Home in the Overview layout: the week's figures, Continue reading, today's goal and the PC and phone reading bars"></p>

<table>
  <tr>
    <td><img src="docs/screenshots/home-shelf.jpg" alt="Home in the Shelf layout: Continue reading with Crime and Punishment large, Up next, and the books on the go as covers"></td>
    <td><img src="docs/screenshots/home-stats.jpg" alt="Home in the Stats layout: the week's figures and reading time by day for this PC and a phone, then when you read, the top books and the hours each month"></td>
  </tr>
</table>

- **Three layouts**, top right: *Overview* (figures first, then your book, then every chart), *Shelf* (your books first, figures in a slim side rail) and *Stats* (the charts big). Each shows a week, 30 days or a year, in one of six colours.
- **Today's goal:** a gauge for the minutes you read today against your goal. Change it on the gauge or in Settings › Reading defaults (10 minutes to 2 hours, or type any number of minutes from 5 to 600 in Custom; 30 minutes to start with).
- **The pie** has a Books | Space switch. Books splits your library into Fiction, Non-fiction, Comics and Unsorted. Space shows how many bytes each format takes. Katana sorts books by itself, so some stay Unsorted at first.
- **What you kept** (Stats layout): bubbles for the highlights, words and notes you made this month, and the latest three things you kept.
- **PC and phone:** bars that show how much of your reading happened on this PC and how much on a linked phone.
- **Continue reading:** the book you read last, where you read it (this PC or your phone), how far you are, the time left at your pace, your days with it, and the other books on the go. The Shelf layout also shows what's up next on your Reading next list.

The sidebar groups the rest. **Learning** holds My words, Notes and Journal. **Devices** holds This PC, each phone you linked, and Link a device.

## Notes and Review

A note is a card. Select words and write a note, or write one with no passage at all.

<p align="center"><img src="docs/screenshots/notes-by-book.jpg" alt="Notes by book"></p>

- **Kinds:** Idea, Inspiration, Interpretation, Question, Fact and Highlight. Each has its own colour. Change a card's kind any time. You can rename the kinds, add your own, or remove one (its cards turn into Highlights).
- **Tags:** type `#love` or `#grief` in a note and it becomes a tag. Search finds notes by their words and by their tags.
- **Three views:** *By book* (each book's cards under its chapters, in reading order), *All cards*, and *By kind*.
- **A note with no passage:** write it while you read (A note here, in the reader's marks panel). The card remembers the place in the book where you wrote it. These notes stay on your devices and are not sent to Grimmory.
- **Peek:** from a card, open the passage in its place in the book. Peek never shows you what is ahead of where you are: when the passage is at or past your reading place, the text after it stays hidden until you get there. A book you finished is never hidden.
- **Export:** Markdown for one book (one file in reading order, ready for Obsidian), for every book (a file each) or by kind (a file each), and every card as a CSV (open it in a spreadsheet).
- **Review:** Katana shows you up to three of your notes a day. **Keep** brings the note back in a month. **Let it go** takes it out of Review for good (the note itself stays).

<table>
  <tr>
    <td><img src="docs/screenshots/notes-peek.jpg" alt="Peek: a note's passage in its place in the book, with the text around it and the note under it"></td>
    <td><img src="docs/screenshots/notes-export.jpg" alt="The Export menu on Notes: one book, every book or by kind as Markdown, and every card as CSV"></td>
  </tr>
</table>

<p align="center"><img src="docs/screenshots/review.jpg" alt="Review: a note card with Keep and Let it go"></p>

## The Journal

Learning › Journal has three tabs and an Export button.

<p align="center"><img src="docs/screenshots/journal-days.jpg" alt="The Journal's Days tab"></p>

- **Days:** a four-week calendar. Click a day for its page: a timeline of your sittings (this PC and your phone), the books you read, the notes you kept, the words you looked up, and a Review card.
- **Stats:** the same figures as Home for a week, a month or a year, with what you kept and the pie.
- **Books:** a table of your books for a period. Click a column to sort by it.
- **Export:** the last four weeks as one Markdown file (day by day), those weeks' sittings as a CSV, and your notes as one Markdown file per book.

The Journal never quotes a book. It shows your own notes and the meanings of your words, and for highlights only how many you made.

## Your phone

[Katana for Android](https://github.com/Dawit-Sh/Katana) (1.4.0 or newer) uses this PC as its library.

- **Every book on this PC, on your phone.** The phone shows your whole Local library with its covers and folders, and opens a book straight from here: EPUB, PDF and comics are streamed, so nothing has to be copied first. **Download for offline** keeps a book on the phone for when this PC is off.
- **Your place follows you.** Turn a page on the phone and the place shows up here, and the other way round.
- **Notes, My words and reading time sync both ways.** A note, its kind, its tags and its Review state go across by the note's own id, so the same note is not made twice.
- The phone can show this PC's Home figures, notes, a spoiler-safe peek and the Journal, so both apps show the same numbers.

<table>
  <tr>
    <td><img src="docs/screenshots/link-device.jpg" alt="Link a device: open Katana on the phone, type the six-digit code shown here, and on the same Wi-Fi the phone finds this PC by itself; Tailscale for away from home"></td>
    <td><img src="docs/screenshots/devices.jpg" alt="Devices: this PC, a linked phone with a green dot, and Link a device"></td>
  </tr>
</table>

**Setting it up:**

1. Press **Link a device** in the sidebar. A six-digit code shows for five minutes. Each code links one phone.
2. On the phone, open Katana's Settings › Sources › Katana Desk. It finds this PC on your Wi-Fi by itself: type the code.
3. The first time, Windows asks whether Katana Desk may use the network. **Private networks** is enough for home Wi-Fi.

That's all at home. **To read away from home** (at work, travelling, on mobile data), install [Tailscale](https://tailscale.com) (free for personal use) on this PC and on the phone, and sign in to both with the same account. Katana finds this PC's Tailscale address by itself and switches to it whenever the phone isn't on your home Wi-Fi.

To keep your books there with the window closed, turn on **Keep running in the tray** in Settings › Sync on this Wi-Fi, and **Start with Windows** so it's back after a restart.

A phone still on Katana 1.3 keeps syncing places, marks, new words and reading time with this version, and sees the whole library once it updates. It can't remove words here: Katana 1.3 can delete words saved on this PC in books the phone doesn't have, so this version keeps every word such a phone says it removed. Update Katana on the phone to 1.4.0, and removing words works both ways.

## Install

Grab the newest version from the [releases page](https://github.com/Dawit-Sh/katana-desk/releases/latest).

**Windows 10 or 11:** download `Katana.Desk_<version>_x64-setup.exe` and run it. It installs just for you, no admin needed. Windows may warn you that the app isn't common yet: click More info, then Run anyway.

**Linux:**

- **Any distro:** the `.AppImage`. Make it runnable and open it:
  ```
  chmod +x Katana.Desk_*_amd64.AppImage
  ./Katana.Desk_*_amd64.AppImage
  ```
- **Debian, Ubuntu, Mint and friends:** `sudo apt install ./Katana.Desk_<version>_amd64.deb`
- **Fedora, openSUSE and friends:** `sudo dnf install ./Katana.Desk-<version>-1.x86_64.rpm`

RAR comics (`.cbr`) need `bsdtar` (the `libarchive-tools` package), `unrar`, `7z` or `unar` on Linux. On Windows, most RAR comics open with Windows' own unpacker. A solid or very old RAR can't be opened that way: Katana then tells you to install [7-Zip](https://7-zip.org) and uses it once it's there. Everything else works out of the box.

**Updates:** the Windows app and the AppImage look for a new version once a day and ask before installing it (Settings › About). With the .deb or .rpm, grab the new package from the releases page. What changed in each version is in [CHANGELOG.md](CHANGELOG.md).

**Dictionaries:** they download the first time you look a word up (about 160 MB for both), then work offline.

## Getting started

1. **Local:** click Add a folder and pick where your books are.
2. **Grimmory:** click Add a server, type your server's address and sign in. Your password goes to Grimmory once and isn't kept.
3. Click a book to see its page, double-click (or press Enter) to read. Press `?` anytime to see every key.

The first time you open Katana Desk, a short setup walks you through the same steps. Each step has a **How?** button with a guide in plain words.

<p align="center"><img src="docs/screenshots/first-run.jpg" alt="The first-run setup: Welcome to Katana, with Books on this PC, A Grimmory server, On my phone too and Away from home to pick from"></p>

## Build it yourself

You need [Rust](https://rustup.rs), [Node.js](https://nodejs.org) LTS, and on Windows the Visual Studio C++ Build Tools. On Linux, the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/#linux) (WebKitGTK 4.1 and friends) and a C++ compiler for DjVuLibre.

```
npm install
npm run tauri dev      # run it while you work on it
npm run tauri build    # an installer in src-tauri/target/release/bundle
```

GitHub Actions builds and tests every push on Windows and Linux (`.github/workflows/ci.yml`), and `release.yml` makes the installers for a release. How every part works is in [docs/features.md](docs/features.md).

## Credits

Katana Desk stands on a lot of good work:

- [lykaiosx](https://github.com/lykaiosx) built the library server for the phone, Home, Notes and Review, the new Journal, the tray, the first-run setup and the new file kinds (0.5.0)
- [Tauri](https://github.com/tauri-apps/tauri) for the window, files and network (MIT or Apache-2.0)
- [foliate-js](https://github.com/johnfactotum/foliate-js) for EPUB, MOBI, AZW3 and FB2 (MIT)
- [PDF.js](https://github.com/mozilla/pdf.js) for PDF (Apache-2.0)
- [DjVuLibre](https://djvu.sourceforge.net/) for DjVu, built in from source (GPL-2.0-or-later)
- English [Wiktionary](https://en.wiktionary.org) through [wiktextract](https://github.com/tatuylonen/wiktextract) and [kaikki.org](https://kaikki.org) (CC BY-SA 4.0)
- [Open English WordNet](https://github.com/globalwordnet/english-wordnet) (CC BY 4.0), also inside the app as the words graph's synonym index
- [Open Library](https://openlibrary.org) for finding covers online
- Fonts: Literata, Source Serif, Noto Serif, Manrope and Atkinson Hyperlegible (all SIL Open Font License), and Material Symbols (Apache-2.0)
- [Readest](https://github.com/readest/readest) for ideas on how a Tauri reader can feel (no code taken)

## Licence

GPL-3.0-or-later, like Katana. See [LICENSE](LICENSE).
