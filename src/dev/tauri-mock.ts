// DEV ONLY: a stand-in for the Rust side, so Home can be checked in a plain browser (vite.mock.config.ts puts this
// script in front of main.tsx; the app's own vite.config.ts and the production bundle never see it). Every command
// answers with the board's sample data (mock-data.ts); covers come from the dev server's /__kmock/ folder.
// URL switches: ?theme=graphite|paper|…  ?layout=overview|shelf|stats  ?colour=lime|…  ?empty=1  ?ws=1  ?long=1
//   round 3: ?nopeer=1 (no phone linked)  ?peeroff=1 (sync on this Wi-Fi off)  ?nonotes=1 (no cards yet)  ?firstrun=1
//   ?pending=1 (books not sorted into kinds yet)  ?epub: KATANA_MOCK_EPUB opens for every EPUB book (the reader)
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import { buildMock, type MNote } from "./mock-data";
import { DEFAULT_KINDS } from "../lib/notes";
import type { Word } from "../lib/words";

type Internals = { invoke?: unknown; convertFileSrc?: (p: string, proto?: string) => string };
const w = window as unknown as { __TAURI_INTERNALS__?: Internals; __KMOCK__?: unknown };

// never inside the real app: Tauri puts its own internals in before any page script runs
if (!w.__TAURI_INTERNALS__?.invoke) {
  const q = new URLSearchParams(location.search);
  const data = buildMock({ empty: q.has("empty"), weekSittings: q.has("ws"), long: q.has("long") });
  const settings = new Map<string, string>();
  if (q.get("theme")) settings.set("theme", q.get("theme")!);
  if (q.get("layout")) settings.set("home.layout", q.get("layout")!);
  if (q.get("colour")) settings.set("home.colour", q.get("colour")!);
  // ?firstrun: the setup shows ("0" forces it even with books); ?firstrun&empty: a new user, the folder fills the library
  settings.set("setup.done", q.has("firstrun") ? "0" : "1");
  const calls: [string, unknown][] = [];
  const unknown = new Set<string>();
  const words: Word[] = data.words;

  // ---------- round 3: notes, review, the journal, devices ----------
  let notes: MNote[] = q.has("nonotes") ? [] : data.notes;
  const titleOf = (id: number) => data.books.find((b) => b.id === id)?.title ?? "Untitled";
  const out = (n: MNote) => { const { ctx: _c, past: _p, ...rest } = n; return { ...rest, tags: rest.tags.join(" "), pageLabel: rest.page }; };
  const RV_ORDER = [7, 2, 1];
  // the reader's highlights are the same rows as the cards (as in the Desk's database): the look kept beside them
  const looks = new Map<number, { color: string; style: string }>();
  const tagList = (v: unknown) => (Array.isArray(v) ? (v as string[]) : String(v ?? "").split(/\s+/).filter(Boolean));
  const hlOut = (n: MNote) => ({
    id: n.id, uuid: n.uuid, bookId: n.bookId, cfi: n.cfi ?? "", text: n.text, chapter: n.chapter, fraction: n.fraction, pageLabel: n.page,
    color: looks.get(n.id)?.color ?? "yellow", style: looks.get(n.id)?.style ?? "highlight", note: n.note || null, createdAt: n.createdAt, updatedAt: n.updatedAt,
    remoteId: null, syncState: "local", kind: n.kind, tags: n.tags, reviewAt: n.reviewAt, reviewOut: n.reviewOut,
  });
  const peer = {
    enabled: !q.has("peeroff"), running: !q.has("peeroff"), error: null as string | null, port: 47615, name: "NZXT", address: "192.168.1.20",
    code: null as string | null, codeUntil: null as number | null,
    devices: q.has("nopeer") ? [] : [{ deviceId: "a15", name: "Galaxy A15", pairedAt: Date.now() - 10 * 86_400_000, seenAt: Date.now() - 2 * 60_000 }],
    syncing: [] as unknown[], lastSync: null,
  };
  const peerOut = () => structuredClone(peer);
  if (q.has("nopeer")) data.dash.devices = data.dash.devices?.filter((d) => d.kind === "pc");
  // ?pending=1: the background sort hasn't reached every book yet (library.kindsPending)
  if (q.has("pending")) data.dash.library.kindsPending = 1204;

  const journal = (period: string) => ({
    today: data.dash.today,
    year: data.dash.year.year,
    days: data.dash.year.days,
    period: period.startsWith("day:") ? "week" : period,
    from: period.startsWith("day:") ? period.slice(4) : data.dash.week.days[0][0],
    periodSeconds: data.dash.week.seconds,
    weekSeconds: data.dash.week.seconds,
    yearSeconds: data.dash.months.reduce((s, x) => s + x, 0),
    finishedYear: data.dash.finished.year,
    finishedPeriod: data.dash.finished.week,
    books: [],
    weekdays: data.dash.weekdays,
    weekdayCount: [1, 1, 1, 1, 1, 1, 1],
    hours: data.dash.hours,
    months: data.dash.months,
    // the real command always sends 16 days, oldest first: [day, pages, seconds]
    speed: Array.from({ length: 16 }, (_, i) => {
      const d = new Date(data.dash.today + "T12:00:00");
      d.setDate(d.getDate() - (15 - i));
      const day = d.toISOString().slice(0, 10);
      return [day, i % 4 === 3 ? 0 : 30 + ((i * 17) % 50), i % 4 === 3 ? 0 : 900 + ((i * 431) % 2400)] as [string, number, number];
    }),
    bestDay: null,
    unloggedSeconds: 0,
  });

  mockWindows("main");
  mockIPC(
    (cmd, args) => {
      const a = (args ?? {}) as Record<string, unknown>;
      calls.push([cmd, a]);
      switch (cmd) {
        case "home_dashboard": return structuredClone(data.dash);
        case "get_library": return { folders: data.folders, books: data.books, scan: { scanning: false, lastScan: data.dash.at, done: 0, total: 0 } };
        case "get_book": return data.books.find((b) => b.id === a.id) ?? null;
        case "add_paths": {
          if (!data.books.length) {
            const full = buildMock({ empty: false, weekSittings: false, long: q.has("long") });
            data.books = full.books;
            data.folders = full.folders;
            setTimeout(() => emit("library-changed"), 300);
          }
          return null;
        }
        case "grimmory_sign_in":
          return new Promise((ok, no) =>
            setTimeout(() => {
              if (!String(a.password ?? "")) return no("Wrong username or password");
              ok({ url: String(a.url), user: String(a.user), signedIn: true, signedOut: false, reach: "online", syncing: true, syncDone: 0, syncTotal: 1204, lastSync: null, lastError: null, waiting: 0 });
            }, 700),
          );
        case "get_setting": return settings.get(String(a.key)) ?? null;
        case "set_setting": settings.set(String(a.key), String(a.value)); return null;
        case "has_mica": return false;
        case "grimmory_status": return { url: "", user: null, signedIn: false, signedOut: false, reach: "unknown", syncing: false, syncDone: 0, syncTotal: 0, lastSync: null, lastError: null, waiting: 0 };
        case "grimmory_match": return null;
        case "grimmory_downloads": return [];
        case "grimmory_catalog": return { books: [], libraries: [], shelves: [] };
        case "covers_custom": return [];
        case "lists": return [];
        case "reading_days": return data.readingDays;
        case "words_list": return a.bookId == null ? words : words.filter((x) => x.bookId === a.bookId);
        case "review_due": return [];
        case "review_answer": {
          const x = words.find((y) => y.id === a.id);
          if (!x) return null;
          const t = Date.now();
          x.reviewedAt = t;
          x.reviewLevel = a.known ? (a.first ? 3 : Math.max(3, x.reviewLevel + 1)) : 1;
          if (x.reviewLevel >= 3) x.learnedAt = t;
          return x;
        }
        case "journal_stats": return journal(String(a.period ?? "week"));
        case "peer_status": return peerOut();
        case "peer_set_enabled": peer.enabled = peer.running = !!a.on; if (!a.on) { peer.code = null; peer.codeUntil = null; } return peerOut();
        // like the real one: pairing turns sync on this Wi-Fi on when it's off
        case "peer_pair_open": peer.enabled = peer.running = true; peer.code = "482917"; peer.codeUntil = Date.now() + (q.has("shortcode") ? 4000 : 5 * 60_000); return peerOut();
        case "peer_pair_close": peer.code = null; peer.codeUntil = null; return peerOut();
        case "peer_forget": peer.devices = peer.devices.filter((d) => d.deviceId !== a.deviceId); data.dash.devices = data.dash.devices?.filter((d) => d.id !== a.deviceId); return peerOut();
        case "app_background": return { tray: true, autostart: true };
        case "notes_list": {
          const s0 = String(a.q ?? "").toLowerCase();
          return notes.filter((n) => (a.bookId == null || n.bookId === a.bookId) && (a.kind == null || n.kind === a.kind) && (a.tag == null || n.tags.includes(String(a.tag))) && (!s0 || `${n.text} ${n.note}`.toLowerCase().includes(s0))).map(out);
        }
        case "notes_books": {
          const ids = [...new Set(notes.map((n) => n.bookId))];
          return ids.map((id) => { const b = data.books.find((x) => x.id === id); const mine = notes.filter((n) => n.bookId === id);
            return { bookId: id, title: titleOf(id), author: b?.author ?? null, count: mine.length, fraction: b?.fraction ?? null, page: null, pages: null, lastAt: Math.max(...mine.map((n) => n.createdAt)) }; });
        }
        case "notes_kinds": return settings.get("notes.kinds") ?? JSON.stringify(DEFAULT_KINDS);
        case "notes_kinds_set": {
          const k = (a.kinds ?? JSON.parse(String(a.value))) as { id: string }[];
          settings.set("notes.kinds", JSON.stringify(k));
          const ids = new Set(k.map((x) => x.id));
          for (const n of notes) if (!ids.has(n.kind)) n.kind = "hl";
          return null;
        }
        case "note_update": {
          const n = notes.find((x) => x.id === a.id);
          if (!n) throw "no such note";
          if (typeof a.kind === "string") n.kind = a.kind;
          if (a.tags != null) n.tags = tagList(a.tags);
          if (typeof a.note === "string") n.note = a.note;
          n.updatedAt = Date.now();
          return out(n);
        }
        // ---------- the reader (?epub: KATANA_MOCK_EPUB served for every .epub) ----------
        case "reader_prefs": return { book: null, default: null };
        case "bookmarks": return [];
        case "marks_sync_state": return "local";
        case "marks_lost": return null;
        // like the Desk: his own notes (no passage) stay off the reader's list; they come through notes_list
        case "highlights": return notes.filter((n) => n.bookId === a.bookId && n.text.trim()).map(hlOut);
        case "add_highlight": {
          const id = Math.max(0, ...notes.map((n) => n.id)) + 1, t = Date.now();
          const n: MNote = { id, uuid: `mock-hl-${id}`, bookId: Number(a.bookId), kind: String(a.kind ?? "hl"), tags: tagList(a.tags), text: String(a.text ?? ""), note: String(a.note ?? ""),
            chapter: (a.chapter as string) ?? null, page: (a.pageLabel as string) ?? null, fraction: (a.fraction as number) ?? null, cfi: String(a.cfi ?? ""), createdAt: t, updatedAt: t, reviewAt: null, reviewOut: false, ctx: null, past: false };
          looks.set(id, { color: String(a.color ?? "yellow"), style: String(a.style ?? "highlight") });
          notes = [...notes, n];
          return hlOut(n);
        }
        case "update_highlight": {
          const n = notes.find((x) => x.id === a.id);
          if (!n) return null;
          looks.set(n.id, { color: String(a.color), style: String(a.style) });
          n.note = String(a.note ?? "");
          n.updatedAt = Date.now();
          return hlOut(n);
        }
        case "remove_highlight": notes = notes.filter((x) => x.id !== a.id); return 1;
        case "restore_highlight": {
          const h = a.h as ReturnType<typeof hlOut>;
          looks.set(h.id, { color: h.color, style: h.style });
          notes = [...notes, { id: h.id, uuid: h.uuid, bookId: h.bookId, kind: h.kind, tags: h.tags, text: h.text, note: h.note ?? "", chapter: h.chapter, page: h.pageLabel, fraction: h.fraction,
            cfi: h.cfi, createdAt: h.createdAt, updatedAt: Date.now(), reviewAt: h.reviewAt, reviewOut: h.reviewOut, ctx: null, past: false }];
          return h;
        }
        case "note_add": {
          const id = Math.max(0, ...notes.map((n) => n.id)) + 1, t = Date.now();
          const n: MNote = { id, uuid: `mock-note-new-${id}`, bookId: Number(a.bookId), kind: String(a.kind ?? "idea"), tags: tagList(a.tags), text: "", note: String(a.note ?? ""),
            chapter: (a.chapter as string) ?? null, page: (a.pageLabel as string) ?? null, fraction: (a.fraction as number) ?? null, cfi: (a.cfi as string) ?? null, createdAt: t, updatedAt: t, reviewAt: null, reviewOut: false, ctx: null, past: false };
          notes = [...notes, n];
          return out(n);
        }
        case "review_queue": {
          const due = notes.filter((n) => !n.reviewOut && (n.reviewAt == null || n.reviewAt <= Date.now()));
          const rank = (n: MNote) => { const i = RV_ORDER.indexOf(n.id); return i < 0 ? 99 : i; };
          return due.sort((x, y) => rank(x) - rank(y)).slice(0, Number(a.n ?? 3)).map(out);
        }
        case "review_mark": {
          const n = notes.find((x) => x.id === a.id);
          if (n) { if (a.keep) n.reviewAt = Date.now() + 30 * 86_400_000; else n.reviewOut = true; }
          return n ? out(n) : null;
        }
        case "peek": {
          const n = notes.find((x) => x.id === a.id);
          if (!n || !n.ctx) return null;
          const i = n.ctx.para.indexOf(n.text);
          return { before: n.ctx.before, para: n.ctx.para, mark: i < 0 ? null : [i, i + n.text.length], after: n.past ? null : n.ctx.after, hidden: n.past, chapter: n.chapter, page: n.page };
        }
        case "notes_export": return { files: a.scope === "book" || a.format === "csv" ? 1 : 2, path: a.path };
        case "journal": return { days: data.journalDays.slice(-Number(a.days ?? 28)) };
        case "journal_books": return data.journalRows[(String(a.period ?? "week") as "week" | "month" | "year")] ?? [];
        case "journal_export": return { files: a.kind === "md" ? data.journalDays.filter((d) => d.seconds).length : 1, path: a.path };
        case "plugin:dialog|save": { const f = (a.options as { defaultPath?: string } | undefined)?.defaultPath ?? "export"; return `C:\\Users\\Test\\Exports\\${f}`; }
        case "plugin:dialog|open": return "C:\\Users\\Test\\Exports";
        case "plugin:app|version": return "0.5.0";
        case "install_kind": return "windows";
        case "book_status": return null;
        case "dict_status": case "dict_refresh": return { url: "", defaultUrl: "", builtin: [], stardict: [] };
        case "words_fill_meanings": return 0;
        case "marked_books": return [];
        case "learning_stats": return {
          words: { total: words.length, new: 4, learning: 4, learned: words.length - 8, due: 0 },
          reviews: { total: 40, year: 40, firstTry: 0.7, weeks: Array(53).fill(0).map((_, i) => (i * 7) % 5), learnedYear: 12 },
          revisits: { year: 18, weeks: Array(53).fill(0).map((_, i) => (i * 3) % 4), highlights: 48, notes: 12, bookmarks: 31, words: words.length, edits: 6, most: null },
          lookupsYear: 26,
          lookupWeeks: Array(53).fill(0).map((_, i) => (i * 5) % 3),
        };
        case "local_dashboard": return null;
        case "pdf_covers_todo": return [];
        case "open_book_window": case "mark_opened": case "learning_log": case "reveal": return null;
        case "grimmory_closed": case "grimmory_keep_up": case "grimmory_open_place": case "marks_sync_book": case "save_progress": case "add_reading": case "place_marks": return null;
        default:
          if (cmd.startsWith("plugin:window|is_")) return false;
          if (cmd.startsWith("plugin:")) return null;
          unknown.add(cmd);
          return null;
      }
    },
    { shouldMockEvents: true },
  );
  // covers: `covers/<id>.jpg` in the mock library, served by the dev server from the board's covers folder
  w.__TAURI_INTERNALS__!.convertFileSrc = (p: string) => `/__kmock/${p.replace(/\\/g, "/").split("/").map(encodeURIComponent).join("/")}`;
  // a phone typing the code: it's linked, and Katana says so
  const link = (name = "Pixel 8") => {
    peer.devices.push({ deviceId: `d${peer.devices.length + 1}`, name, pairedAt: Date.now(), seenAt: Date.now() });
    peer.code = null;
    peer.codeUntil = null;
    emit("peer-changed");
  };
  w.__KMOCK__ = { calls, unknown, settings, data, notes: () => notes, peer, link };
}
