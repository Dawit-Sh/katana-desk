# Katana Desk, in detail

Everything the app does, part by part, with the bits that matter if you want to change the code.

## The window and Local folders

- Katana's own 48 px title bar (decorations off): fold button, the ink katana, "Katana 刀", search, Windows-shaped 46 px
  caption buttons. Hold the mouse on Maximise for Windows' Snap layouts
  ([tauri-plugin-decorum](https://github.com/clearlysid/tauri-plugin-decorum)). Mica behind the title bar and sidebar
  (Tauri's window effects, [window-vibrancy](https://github.com/tauri-apps/window-vibrancy)). Drag empty parts of the bar to
  move the window, double-click to maximise. The window shows only once drawn, so no white flash.
- The sidebar (248 px) folds to an 80 px rail by its button or under 1200 px wide; under 840 px it is a drawer.
- Themes from Katana's tokens: Paper when Windows is light, Graphite when dark (Settings can fix one).
- Local: add folders; they are scanned at start and watched while open ([notify](https://github.com/notify-rs/notify)),
  shown as folders with two real covers peeking out, with a path (Books › Nonfiction) and a "Folders up to date" pill.
  Drop files or folders anywhere, or Add books. Everything lives in SQLite ([rusqlite](https://github.com/rusqlite/rusqlite))
  in the app's data folder. Books are read where they are: nothing is ever moved, renamed or deleted.
- The covers grid at Large size with real covers from the books. One click shows the book's page at the side (400 px),
  double-click or Enter opens it.
- Reading: arrows, Space, Page Up/Down, the wheel and clicks in the outer fifth turn pages; the chapter on top, the page
  and pages left in the chapter below; the reading place is remembered.

## Grimmory

- Sign in to [Grimmory](https://github.com/grimmory-tools/grimmory) from the Grimmory page (or Settings › Sources, where the
  server address can be changed). The password goes to Grimmory once and is never kept; the sign-in renews itself through
  one path, one renewal at a time, saved the moment it arrives (Grimmory replaces the refresh token on every renewal).
- The whole library comes down once, page by page (Grimmory's app API, 50 books a page, six pages at a time) into SQLite,
  showing as it arrives. Later starts fetch only what changed: new books, reading places that moved elsewhere, books that
  went away, and once a day a full pass for changed titles and covers. Libraries, shelves and magic shelves come too, as
  filters, with sorting (last read, added, title, author), covers or list, and search over title, author, series and tags.
- Covers are fetched once at full size, made library-sized and kept on this PC (`kcover://`).
- Downloads pause and go on where they stopped (HTTP Range with `If-Range`, partial bytes kept apart until the file is
  whole). They wait for silence, never for a total time; a lost connection waits for Grimmory and goes on by itself;
  Try again checks Grimmory at once.
- The reading place syncs both ways for Grimmory books and for Local copies of the same file (matched by KOReader's partial
  MD5, read from Grimmory as twelve 1 KB samples): it goes up a few seconds after a page turn and when the book closes, and
  a book opens at Grimmory's place when that's the latest read. A place behind this PC's is asked about first ("Go there" or
  "Stay here"). A time without a zone is never compared with this PC's clock.
- The first sign-in looks for Grimmory on this PC's network by itself: every address of the networks this PC is on is
  asked, nearest first, for Grimmory's health check (`/api/v1/healthcheck`, no sign-in needed), and the address fills in.
  A network still waking up gets two more tries; a sign-in that finds nothing says what to check in plain words.
- The library syncs in the background whichever page is on screen: at start, every 10 minutes, when the window comes
  back to the front, and as soon as Grimmory answers again after being away.
- Reading statuses both ways: one set here goes up at once (or waits while Grimmory is away and goes up when it's back);
  one changed on Grimmory's site or by Katana on a phone comes down with every sync (Grimmory's books by status, eight
  small lists), so Unread empties the place here and Read gives the book its finished day.
- One slow reply never shows Grimmory offline (a second look 1.5 s later); offline, its health check is asked every
  30 seconds, and places, statuses and marks waiting here go up when it's back.

Sync lives in Rust (`src-tauri/src/grimmory/`, [reqwest](https://github.com/seanmonstar/reqwest)); the place rules are in
`place.rs` with their tests (`cargo test`).

## Reading

- The top bar and the pill bar float over the page and fade after 2 s of a still mouse; the first move brings them back.
  They stay while a floating panel, a footnote or Grimmory's question is open.
- Panels float over the page (Contents and Search on the left, Bookmarks and Reading settings on the right). The pin docks
  one beside the page and the page moves over; a pinned side stays pinned for every book. A window too narrow to dock keeps
  it floating.
- Pages: Auto (two pages when the page has 1200 px of room, else one), One, Two or Scroll.
- Contents with each chapter's page (the printed page when the book has a page list), the chapter you're in lit up,
  nested parts folding.
- Search in the book: every match marked on the pages, a counter ("3 of 42"), Enter and Shift Enter for the next and
  previous, the matches listed by chapter.
- Reading settings (Aa), per book, with "Save as default" for books without their own: font (the book's own, Noto Serif,
  Literata, Source Serif, Manrope, Atkinson Hyperlegible, all bundled), size, line spacing, alignment, margins,
  hyphenation, the book's own styles on or off, page colours (as the app, Paper, Sepia, Grey, Dusk, Black), the layout,
  and footnotes in a pop-up or followed. Every choice with a look is drawn as a little picture of the result.
- Footnotes open in a pop-up over the page, with "Go to the note".
- Bookmarks: Ctrl B, a click on the page's top corner or the ribbon button; the ribbon hangs on a marked page. The marks
  panel lists them with their page, chapter and first words, searchable, with the place you are between them.
  They are kept in SQLite shaped for Grimmory sync in milestone 4 (local book id, uuid, remote id and CFI, sync state,
  a tombstone for removals Grimmory has to hear about).
- "Back to p. N" after any jump (contents, search, a link, the slider, a bookmark, a footnote's "Go to the note");
  it flips, so you can hop between the two places.
- The reading place keeps syncing with Grimmory as in milestone 2; a jump counts as reading.

## Highlights and notes

- Select words and the selection card shows above them: Highlight, Note, Copy, Look up, and five colour dots. One click on a dot highlights in that colour and the last style.
- Four styles: highlight, underline, strike and squiggle, drawn by foliate-js's overlayer. On dark pages a highlight
  lightens the words under it.
- Click a highlight for its card: the styles as little pictures in its colour, the colours, its note (click to write,
  Enter saves), Copy, and Delete with Undo.
- The marks panel ("Marks in this book"): All, Highlights, Notes and Bookmarks, in reading order under their chapters,
  with "You're here", search, previous and next mark, names and notes for bookmarks right in the list, and Export Markdown.
- The Bookmarks page: every book with marks, a search across every mark of every book, and the picked book's marks; a mark
  opens the book there.
- Markdown export of a book's bookmarks (names, first words, notes) and highlights (under their chapters, with notes).
- Highlights and bookmarks sync both ways with Grimmory for EPUBs (`/api/v1/annotations`, `/api/v1/bookmarks`, names and
  notes), sharing them with Grimmory's web reader and KOReader. foliate-js's CFIs are the web reader's own, so places go
  across as they are. The last change wins with a 2-minute margin, a removal on one side removes it on the other unless
  it was changed there later, a lost answer is matched by place instead of sent twice, and a server that suddenly lacks
  most of a book's marks is asked about instead of believed. Grimmory's zone-less times are never compared with this PC's
  clock: they are first put on it with the server's own "now". MOBI, AZW3, FB2 and CBZ marks stay on this PC.

## Words

- Full dictionaries built in and offline: English Wiktionary (from [wiktextract](https://github.com/tatuylonen/wiktextract)'s
  data on [kaikki.org](https://kaikki.org), CC BY-SA 4.0) and [Open English WordNet](https://github.com/globalwordnet/english-wordnet)
  (CC BY 4.0). They come down on the first look up (about 138 MB and 21 MB), with progress, Pause and Go on; a download
  goes on where it stopped after a cut connection or a restart, and each file is checked against its SHA-256 before it's
  used. Settings › Dictionaries shows them, removes them, and has the address they come from.
- Your own StarDict dictionaries (`.ifo` with its `.idx` and `.dict` or `.dict.dz`, `.syn` too) are read where they are and
  get their own tab. Their HTML is shown as plain text.
- The word card: double-click a word, or select words and press L (or Look up). Each dictionary that knows the word has a
  tab: senses with examples, pronunciation, origin, similar words (a click looks them up, with a way back) and the sentence
  from the book with the word set apart. A form finds its headword ("geese" goose, "clutching" clutch, "ran" run). Save to My
  words, Full entry, and a small button that looks the word up on Wiktionary online. Lookups take a few milliseconds.
- My words, in the sidebar and as the Words tab of the marks panel: each word with its meaning from the built-in
  dictionary, the sentence it was met in, the book and page; search, a book filter, the full entry and a note per word, a
  way back to the sentence, Take out with Undo, and Markdown export.
- Review cards: the word and its sentence, then its meaning (Space); 1 Again, 2 I know it. Katana's schedule: a word known
  comes back after 1, 3, 7, 14, then 30 days; Again brings it back later in the same round.
- The learning numbers for the Journal (milestone 7) are kept from now on: words learned (known at the 7-day step), reviews
  and first-try answers, words looked up, and highlights, notes, bookmarks and words gone back to from a list.
- **The words graph** (My words › Graph, as in Katana on Android): every book with the words saved from it around it, a
  curved line from each word to its book, and words of the same meaning joined by a tapered zigzag, within and across
  books. Same meaning = two words sharing a WordNet sense group (base forms too: "grasping" counts as grasp, "ran" as run),
  or the same word saved twice. Zoomed out, books are small rectangles; zoomed in, their covers. One book (the book
  filter): its cover in the middle, its words round it, other books' words of the same meaning faint further out, and a
  card at the side with how far its words are. Words: learned filled with a soft glow, learning filled in a second colour,
  new hollow (never reviewed: new; at the week's step: learned). All / Learned / Learning / New and the search fade the
  rest. The wheel or a pinch zooms round the pointer, a drag pans, Show everything fits it all. Hover a word to light up
  its synonyms; click it for its card (meaning, pronunciation, the sentence with the word in bold, book, page and date,
  reviews and looks back, Same meaning chips, Open in book, Review); double-click flies to it; click a book to zoom to its
  words; Esc or a click on nothing closes the card. Play the links brings the words in the order they were saved, about
  one a second (2x, 4x), the line from the book first and then the zigzags, with a timeline to click to jump.
  The layout is a small settling force simulation in Rust (`wordgraph.rs`, Android's constants, the same places each
  time), worked out off the main thread; the page draws it on a canvas only when something moves (about 1 ms a frame
  for 300 words).
- The synonym index comes inside the app (`src-tauri/resources/katana-synonyms-en.sqlite`, 2.4 MB, Open English WordNet
  2025, CC BY 4.0), so the graph joins words before the dictionaries are downloaded.

The dictionary files are made once by `tools/build-dictionary.py` (see its notes) and published with the app's releases;
its `synonyms` step makes the graph's index from Katana's English pack.

## PDF, DjVu and comics

- PDFs, DjVu books and comics (CBZ, and CBR) open in a page view: each page drawn sharp for the size it's shown at,
  only the pages near the screen drawn.
- The top bar has zoom (out, the percentage, in; Ctrl + / Ctrl − / Ctrl 0, Ctrl and the wheel), and pictures for how the
  page fits (Fit width, Fit page) and how pages are laid out (Scroll, One page, Two pages, the first page and wide pages
  alone, like a printed book). Comics also have Left to right and Right to left (manga), and Scroll for webtoons. The
  choice is kept per book, and the last one is where a new book starts.
- A side panel with three tabs: Pages (every page small, drawn as it scrolls into view, with its find matches and a
  ribbon on bookmarked pages), Contents (the PDF's or DjVu's outline, the part you're in lit up) and Marks (the same
  marks list as EPUB: highlights, notes, bookmarks, words, export). It floats over the page, or docks with the pin.
- Find (Ctrl F) in a PDF's text and a DjVu's hidden text: every match is marked on the page, a counter ("2 of 14"),
  Enter and Shift Enter, and the matches per page in Pages. The first match is the next one from the page you're on.
- Select words (an invisible text layer lies over the page) and the selection card shows: highlights in five colours
  and four styles (highlight, underline, strike, squiggle), notes, Copy and Look up (the word card from milestone 5;
  a double-click on a word looks it up too). A highlight with a note gets a pin on the page; click it, or the highlight,
  for its card. The highlighter in the top bar highlights words as soon as they're selected. They're kept in the same
  highlights table as EPUB, placed by page and the words' place in the page's text (`page:12:340-388`).
- Bookmarks: Ctrl B, the corner of any page, or the ribbon button; the ribbon hangs on marked pages. "Back to p. N"
  after any jump (contents, pages, find, a mark, the slider). Keys: arrows, Space, Page Up/Down, Home, End.
- The reading place is saved by page. For Grimmory books and Local copies of them, PDF and comic places sync with
  Grimmory by page (`pdfProgress` and `cbxProgress`, pages from 1), and bookmarks sync both ways the way Grimmory's own
  readers keep them: a PDF's in `pageNumber`, a comic's page in `cfi`, unnamed ones going up as "Page 12". DjVu books
  come from Local folders only (Grimmory has no DjVu), and their highlights stay on this PC.
- PDF highlights and drawings sync both ways with Grimmory's own PDF reader (its EmbedPDF annotations, one blob per
  book): highlights go up with their words' boxes, colour, style and note, and come back as the same highlight; its pen
  strokes, highlights, text boxes and shapes come down and are drawn over the page. The pen in the top bar draws the
  same ink (five colours and an eraser, Esc stops). An open book keeps up every 30 s and when the window comes back to
  the front: back from another reader with nothing read here since, it follows to the newer page, with Back to p. N.
- Page colours for PDFs, DjVu and comics: as they are, Invert (light on dark), Sepia or Dim, per book.
- Library covers for PDFs (their first page, drawn by PDF.js in the background, once per book), DjVu books (their
  first page, drawn by DjVuLibre) and CBR comics.
- DjVuLibre 3.5.28 is compiled into the app from source with the `cc` crate (MSVC on Windows, g++ or clang++ on Linux):
  see `src-tauri/djvu/djvulibre/KATANA.md`. A CBR that is really a ZIP opens directly; a RAR one is unpacked once into
  the app's data folder by bsdtar (Windows' own `tar.exe` reads RAR), or unrar, 7-Zip or unar on Linux.

## Home

- The first page. `home_dashboard` (Rust `home.rs`) returns every figure in one answer, and the phone gets the same
  answer from `GET /katana-sync/v1/dashboard`, so both apps show the same numbers.
- Three layouts (setting `home.layout`): Overview, Shelf and Stats; six colours (`home.colour`); a period switch (Week,
  30 days, Year).
- **Today's goal** gauge (setting `reading.goal`, 5 to 600 minutes stored, 30 by default). Picked from 10 to 120 minutes, or
  typed in the Custom box (5 to 600), on the gauge's own pill or in Settings › Reading defaults.
- **The pie** switches between Books (Fiction, Non-fiction, Comics, Unsorted) and Space (bytes by format). A book's kind
  comes from its format (comics), a bundled table for Project Gutenberg books, else its EPUB subject words, else Unsorted.
  A background pass sorts the library and `kindsPending` counts the books it hasn't reached.
- **What you kept** bubbles (highlights, words and notes this month) and the latest three, with no passages (Stats layout).
- **PC and phone mix** bars for the week, and Continue reading: the book, where it was last read, its progress, the time
  left at your pace, its last two weeks, and the other books on the go. Shelf adds Up next from the Reading next list.
- **Light or dark** from the sun / moon button in the title bar.
- **Sidebar:** Learning (My words, Notes, Journal) and Devices (This PC, each linked phone with a green dot while in step,
  Link a device). The first run is a setup with a How? guide at each step (`FirstRun.tsx`, `Guide.tsx`).

## Notes and Review

- A note is a highlight row with a `kind` (`idea`, `insp`, `interp`, `q`, `fact`, `hl`), `tags`, a `uuid`, and its Review
  state (`reviewAt`, `reviewOut`). The kinds are editable (setting `notes.kinds`; `hl` is always kept, and removing a
  kind moves its cards to `hl`). Tags are lower-case words typed as `#tag`; a card holds at most 20 tags of up to 40 characters each.
- Views: By book (cards under their chapters in reading order), All cards, By kind. Search covers text, tags and books.
- **A note with no passage**: text is empty and it has its own place (`cfi`, `fraction`). It is stored with
  `sync_state = 'own'`: never sent to Grimmory and not in the reader's highlight list.
- **Peek** (`peek` command): the passage in its paragraph with some text before and after. At or past the reader's saved
  place the text is cut after the passage (`hidden`), and a finished book is never hidden. This and `/notes` are the
  only routes that return book text.
- **Export**: `notes_export` writes Markdown for one book (one file in reading order), every book (a file each) or by
  kind (a file each), and every card as CSV.
- **Review**: `review_queue` gives at most three a day. `review_mark` with keep brings the card back in a month, and
  Let it go sets `reviewOut`, so it never comes back for Review.
- Kind, tag and Review changes touch `changed_at` only, so Grimmory sync isn't triggered. A change of the note text
  still goes to Grimmory.

## Sync with the phone

- **The library for a phone** (0.5.0, `hello`'s `features` adds `library`, `covers`, `pages`, `changes` and `stream`):
  `GET /katana-sync/v1/library?since=&after=&limit=` pages through every Local book, 2000 at most a page (`since` gives
  only the books changed since then, and `gone` for the ones taken off). Each book carries its folder under the library
  folder, never a full path. `GET /katana-sync/v1/books/{id}/cover?w=` is the cover as a JPEG up to 600 px wide, made once
  into `covers/phone/`, with an ETag. `GET .../books/{id}/pages` and `.../pages/{n}?w=` give a comic's or a DjVu book's
  pages as pictures. `GET /api/v1/books/{id}/content` sends the book's file with Range and HEAD, so EPUB and PDF stream;
  a file that can't be read answers with the reason in words (drive not connected, download never finished, locked,
  empty) (`peer/library.rs`, `peer/api.rs`).
- **Live changes:** `GET /katana-sync/v1/changes?since=&wait=` waits up to 30 s and answers as soon as a reading place
  moved or the library changed. A page turn is a place, not a library change.
- **Home and away:** `hello` lists this PC's addresses, `home` (the Wi-Fi's) and `tailscale` (100.64.0.0/10). A phone keeps
  them all and uses whichever answers, so it switches to Tailscale by itself away from home.
- **What's safe to know:** every route but `hello` and `pair` needs the token a phone got when it paired (kept here only
  as its SHA-256). Books, covers and pages are looked up by their number in the library, never by a path a phone sends.
  The server listens only while Sync on this Wi-Fi is on. `KATANA_PEER_BIND=127.0.0.1` and `KATANA_PEER_PORT` are for
  test runs beside a real Desk.
- **Words from older phones** (`peer/words.rs`): `POST /katana-sync/v1/words` takes `removed` only from a phone that sends
  `"protocol": 2` or later (Katana 1.4.0 on). Katana 1.3.x sends the desk's words in books it hasn't got as removed, so
  from a phone without it every word stays; its new and changed words still land.
- **A note's kind from a phone** is taken by id, else by name in any case (`question` is `q`), else left out: a phone's
  mark is never refused for its kind, since kinds can be renamed or removed here.
- **Tray and start with Windows** (`tray.rs`, Settings › Sync on this Wi-Fi): closing the window can leave Katana Desk in
  the tray so a phone can still read from it, and it can start with Windows. One copy runs at a time.
- Protocol 2 adds `notes`, `journal` and `dashboard` to the `features` that `/katana-sync/v1/hello` returns. A phone uses a
  route only when its feature is there.
- Notes sync by uuid. `GET /katana-sync/v1/notes?since=` gives the cards (and the uuids removed since),
  `PUT /katana-sync/v1/notes/{uuid}` changes a card's kind, tags, note or Review state, and
  `GET /katana-sync/v1/notes/{uuid}/peek` gives the spoiler-safe peek. `GET /katana-sync/v1/journal?days=&period=` gives
  the Journal. Every route needs the token a phone got when it paired.
- The Grimmory-shaped annotation routes keep working and now carry `uuid`, `kind`, `tags` and the Review fields.
- Times in the new routes are in milliseconds. The routes and their fields are described in the Katana (Android) repo's sync notes.

## Journal, search and the rest

- **Journal**: the Journal page has three tabs and an Export menu. **Days** is a four-week calendar; a click on a day opens the
  day's page with a timeline of its sittings (this PC and devices), the books read, the notes kept that day, the words
  looked up and a Review card. **Stats** is Home's cards for a week, a month or a year, with What you kept and the pie.
  **Books** is a table of the books read in a period that sorts by any column. **Export** writes the last four weeks as one
  Markdown file (day by day), their sittings as a CSV and the notes as a file per book. The figures come from the reader's
  15-second ticks, which keep the book, the hour and the pages turned. The Journal never shows book text: your own note
  text and word meanings only, and highlights as a count (`src/pages/JournalPage.tsx`, `journal.rs`).
- **Ctrl K, search everything**, anywhere (a book open too): books here and on Grimmory, authors, highlights, notes,
  bookmarks and My words, in every format (EPUB, MOBI, PDF, DjVu, comics). ↑ ↓ move, Enter opens (a mark opens the book
  at it, and counts as going back to it in the Journal), Ctrl Enter opens a book in a window of its own. Type `>` for
  commands (go to a page, the keyboard map, add a folder, a theme, sync now).
- **Settings**, a section at a time: General (what Katana Desk opens on, the app's size), Appearance (eight themes drawn
  as little windows: Follow Windows, Graphite, Paper, Sepia Reading, OLED Reader, High Contrast, Blueprint, Detective
  File; cover size in the library; glass sidebar), Reading defaults (the Aa panel for books without their own),
  Sources (Grimmory, Local folders), Dictionaries, Sync and backup (what syncs, Sync now, a backup of the whole library
  file, every book's marks as Markdown), Keyboard, About (credits and licences).
- **Lists**: your own reading lists, Local and Grimmory books together, from a book's page (Add to a list), a cover's
  right-click menu, or the Lists page (new, rename, remove with Undo, take a book off).
- **Change cover**, from the button on the cover in a book's page or a cover's right-click menu: Grimmory's cover (at
  full size), the book's own cover or its first page (PDF by PDF.js; DjVu and comics), your own picture (drop it, paste
  it with Ctrl V, or choose a file) or Open Library covers found by title and author
  ([Open Library](https://openlibrary.org/dev/docs/api/covers)). Move and zoom it in a 2:3 frame, see it in the library
  and on the reading card, or go Back to the original. Custom covers are saved on this PC (600 by 900 JPEG); Grimmory's
  covers are never touched.
- **The keyboard map**: `?` or Ctrl / anywhere, and in Settings › Keyboard.
- **A second window**: Ctrl+click a cover, a mark or a search result (or Open in a new window from a cover's menu) and
  the book opens in a window of its own; closing the book closes that window. One window stays the default.
- **MOBI, AZW and AZW3 covers**, titles and authors are read from the file (its EXTH header and image records).
- **More file kinds**: a `.prc` with a Mobipocket book inside is read as MOBI (an old PalmDOC `.prc` isn't readable).
  `.cbt` (TAR) and `.cb7` (7z) comics open like CBR. A plain `.zip` is added when it is one book: an EPUB inside, or only
  pictures (a comic). Other zips are left alone. A RAR that Windows' own unpacker can't open (a solid RAR 4, or a very
  old RAR) says so in plain words and asks you to install 7-Zip, which Katana uses when it's installed. It isn't bundled.
- Outside a book, Ctrl + and Ctrl − change the app's size.

## Keys

| Where | Keys |
|---|---|
| Anywhere | Ctrl K search everything · ? or Ctrl / the keyboard map · Ctrl O open a file · Ctrl , settings · Ctrl + / Ctrl − / Ctrl 0 app size (outside a book) · F11 full screen |
| Library | Arrows move between covers · Space or a click shows the book's page · Enter or a double-click opens it · Ctrl+click opens it in a new window · right-click for its menu · Esc closes the page |
| Reading | → Space Page Down next · ← Page Up previous · the wheel · a click in the outer fifth · Ctrl B bookmark · Ctrl F search · Alt ← back to where you jumped from · Ctrl + / Ctrl − / Ctrl 0 text size · a double-click on a word looks it up · Esc closes a card, note or panel, then the book |
| PDF, DjVu, comics | ↓ ↑ scroll, then turn · → ← the next or previous page (swapped right to left) · Space Page Down Page Up a screen or a page · Home End · Ctrl + / Ctrl − zoom, Ctrl 0 fits again, Ctrl and the wheel · Ctrl F find · Ctrl B bookmark · Alt ← back |
| Review cards | Space shows the meaning · 1 Again · 2 I know it · Esc closes |
| Words selected | H highlight · 1 to 5 in that colour · N with a note · C copy · L look up · Esc lets go |
| A highlight's card | Delete removes it · Esc closes it |
