Your whole library on your phone: with Katana 1.4.0, your phone browses every book on this PC and reads it straight from here, at home or away. Also new: Home, Notes with Review, and a rebuilt Journal.

## New in __VERSION__

- **Your whole library on your phone.** Katana Desk now serves every book on this PC to a linked phone running Katana 1.4.0. The phone shows them all with their covers and reads EPUB, PDF and comics streamed from here, with nothing to copy first. Download for offline keeps a book on the phone. Your reading place moves across as you turn pages, and notes, My words and reading time sync both ways.
- **At home and away.** At home the phone reaches this PC over your Wi-Fi. Away from home it reaches it through [Tailscale](https://tailscale.com) (free for personal use), and it switches between the two by itself.
- **Setting it up:** press **Link a device** in the sidebar, then on the phone open Settings › Sources › Katana Desk: it finds this PC, and you type the code. For reading away from home, install Tailscale on this PC and on the phone and sign in with the same account. A phone you already linked stays linked.
- **Keeps running in the tray.** Close the window and Katana Desk stays by the clock, so your phone can still open your books. It can start with Windows too (Settings › Sync on this Wi-Fi).
- **Home**, a new start page in three layouts (Overview, Shelf and Stats) and six colours: today's goal, the week's figures, your library as a pie, how much you read here and on your phone, and the book to carry on with.
- **Notes and Review.** Give a note a kind (Idea, Inspiration, Interpretation, Question, Fact or Highlight) and #tags, see them by book, as cards or by kind, search them, Peek at a passage in its place in the book (never past where you are), export them as Markdown or CSV, and get three a day to look at again.
- **The Journal, rebuilt:** Days (a calendar with a page for each day), Stats and Books, with Export on every tab.
- **A short setup** the first time you open it, with a How? guide for each step, and a sun / moon button in the title bar for light or dark.
- **More files:** `.prc` books, `.cbt` and `.cb7` comics, and a plain `.zip` that holds one book.
- **A book that won't open says why:** drive not connected, folder or file gone, download never finished, locked or empty.
All of this is the work of [lykaiosx](https://github.com/lykaiosx). Thank you!

**Your data:** your library, reading places, highlights, bookmarks, My words and reading time come across to this version as they are. Katana 1.4.0 on the phone still syncs with an older Katana Desk.

**Words and older phones:** Katana 1.3 on a phone can delete words saved on this PC in books that phone doesn't have. This version doesn't let a phone on Katana 1.3 remove words here, so none are lost; a word you delete on such a phone comes back at its next sync. Update Katana on your phone to 1.4.0 too, and removing words works both ways again. If you keep Katana Desk 0.4 with a phone on Katana 1.3, words here can still be lost: update either app, and best both.

## New in 0.4.2

- **PDF.js 6.5 draws your PDFs.** It fixes a problem in PDF.js where a harmful PDF could run its own scripts ([GHSA-hq66-cqwq-w95j](https://github.com/advisories/GHSA-hq66-cqwq-w95j)). Katana Desk never let a PDF run scripts, and now PDF.js itself is fixed too. PDF highlights and bookmarks stay on the same words and pages.

## New in 0.4.1

- **Ctrl Z right after you make something takes it off.** A highlight, a bookmark or a word you just saved comes off with Ctrl Z, and Ctrl Y puts it back.
- **Share card effects.** With the book's cover or your own picture behind a quote, pick an effect: None, Blur, Dither, Halftone, Grain, Mono, Duotone or Pixel.
- **The books you're reading move both ways with Katana.** Every book you're reading here that Katana doesn't have goes to it, and every book you're reading in Katana comes here, into a "From <device>" folder in Local. Past 5 books at once, Katana asks first.
- **Pair a device works with sync off.** Pressing it switches Sync on this Wi-Fi on and shows the code.
- **My words sync** with Katana, both ways, for the books you have on both.
- **Reading time both ways.** Time you read in Katana now counts in the Journal, the analytics, the dashboard and the book's own time here, and time you read here counts in Katana. Each session counts once.

## New in 0.4.0

- **A reading dashboard on Local.** "Pick up where you left off" sits at the top: the book you read last, large, with its chapter, your last note and the time left at your pace, the other books you have open beside it, and the ones gone quiet for two weeks (Set aside moves one off the band). Inside a folder it shows that folder's books. Folder cards are smaller and list the books you're reading in each, with how far you are. The author now shows under every cover. Hide folds the band to one line.
- **Back.** ← Back in the title bar, beside the sidebar button, goes back a step from anywhere: a folder, a Settings section, a list, a book's page, a search, a Journal day. Alt ← and your mouse's back button do the same (in a book, they take you back to where you were before a jump).
- **Ctrl Z undoes, Ctrl Y puts it back.** A removed highlight, note, bookmark or word, a highlight's colour, an edited note, a book's reading status, a list or a book taken off one, a changed cover, a folder taken off Local, a book set aside: each comes back with Ctrl Z, as many steps back as you like. A bar at the bottom says what changed and stays until your next change.
- **Share a highlight as an image**, as on the phone: on paper, dusk or teal, the book's cover colours, the book's cover itself, or a picture of your own (pick one or drop it on the window), blurred or sharp, square or tall. Save image puts it in Pictures\Katana; Copy image puts it on the clipboard to paste into a chat. It's on a highlight's card in a book and on a right-click in Bookmarks.
- **Scroll keeps going between chapters.** In Scroll mode the wheel and the touchpad carry on into the next chapter instead of stopping at a chapter's end.
- **Pairing with Katana by the code alone.** Sync on this Wi-Fi has its own page in Settings, with the code, the time it's good for, and this PC's address as Katana sees it. On the phone (Katana 1.3.0), Settings › Sources › Katana Desk finds this PC by itself, so you only type the code; a code that ran out or was wrong says so. After pairing, the book you're reading here comes to the phone, downloaded there if it isn't, and its place and marks keep in step both ways. A pill at the top of Local shows a sync while it runs and when it's done, and reading on the phone counts toward a book's time left here.
- Settings' boxes give their contents room on every side (the keyboard map, Cover size and Reading defaults ran into their edges).

## New in 0.3.0

- **The words graph.** My words has a Graph view beside the list: each book with the words you saved from it around it, and words that mean the same joined by a zigzag, across books too. Zoom out and the books become small rectangles, zoom in and they're covers again. Hover a word to light up its synonyms, click it for its meaning, sentence and reviews, Open in book or Review it. Pick one book to see its cover in the middle and its words round it. Play the links brings your words in the order you saved them.
- **Grimmory keeps up in the background**, whichever page is open, and catches up as soon as it's back after being away (it used to wait up to half an hour).
- **Reading statuses both ways.** A status changed on Grimmory's site or on your phone shows here (a book marked Unread there loses its place here too), and one set here while Grimmory is away goes up when it's back.
- **Signing in finds Grimmory on your network by itself**, tries again while the network wakes up, and says plainly what to check when nothing answers.
- Katana Desk never opens on Grimmory's sign-in when you only use Local books.

## New in 0.2.1

- The reading card no longer runs past its right edge (the progress bar, Journal › and the Less/More key spilled over on most screens). Its footer now reads "Goal 30 min" to fit; hover it for the whole goal.
- The word of the day's → button is round again and sits in line with Review and I know it.

## New in 0.2.0

- **Sync on this Wi-Fi.** Your Local books can now sync with Katana on your phone or tablet (Katana 1.2.0 or newer) whenever both are on the same Wi-Fi, no Grimmory server needed: reading place, status, highlights and bookmarks. Turn it on in Settings › Sync and backup, press Pair a device, and type the 6-digit code into Katana (Settings › Sources › Katana Desk). The first time you turn it on, Windows asks whether Katana Desk may use the network: Private networks is enough for home Wi-Fi.
- **A new sidebar.** What you're reading is at the top now: today's reading time, the book you're on, and your reading days as a calendar. Days are coloured by a daily goal (30 minutes, change it in Settings › Reading defaults or the Journal). Hover a day to see how long you read, click it to see that day in the Journal. A word from My words sits above Settings, with Review, I know it, and another word.
- A book you mark as Read keeps the day you finished it.

If you have 0.1.0 or newer, it offers this update by itself (or Settings › About › Check for updates).

## Katana Desk

A reader for EPUB, MOBI, AZW3, FB2, PDF, DjVu and comics that keeps your reading place, highlights and bookmarks in sync with Grimmory, with offline dictionaries built in.

## Which file do I want?

- **Windows:** `Katana.Desk___VERSION___x64-setup.exe`. It installs just for you, no admin needed. Windows may warn that the file isn't common yet: More info, then Run anyway.
- **Linux, any distro:** the `.AppImage`. Make it runnable (`chmod +x`) and open it. This one updates itself.
- **Debian, Ubuntu, Mint:** the `.deb` (`sudo apt install ./Katana.Desk___VERSION___amd64.deb`).
- **Fedora, openSUSE:** the `.rpm`.

The Windows build and the AppImage check for updates once a day and ask before installing. The .deb and .rpm show when a new version is out and link here.

## Good to know

- On Linux, RAR comics (.cbr) need `bsdtar` (the `libarchive-tools` package), `unrar`, `7z` or `unar`. The .deb and .rpm suggest it. CBZ and every other format need nothing extra.
- The dictionaries (English Wiktionary and Open English WordNet, about 160 MB together) download the first time you look a word up, then work offline. They come from the [dictionaries-1](https://github.com/Dawit-Sh/katana-desk/releases/tag/dictionaries-1) release.

## Credits

Wiktionary's text is CC BY-SA 4.0 (through [wiktextract](https://github.com/tatuylonen/wiktextract) and kaikki.org), Open English WordNet is CC BY 4.0 (also inside the app, as the words graph's synonym index). Books are drawn by [foliate-js](https://github.com/johnfactotum/foliate-js) (MIT), [PDF.js](https://github.com/mozilla/pdf.js) (Apache-2.0) and [DjVuLibre](https://djvu.sourceforge.net/) (GPL-2.0-or-later). Katana Desk itself is GPL-3.0-or-later.
