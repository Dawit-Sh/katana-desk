// DEV ONLY: a stand-in for the Rust side, so Home can be checked in a plain browser (vite.mock.config.ts puts this
// script in front of main.tsx; the app's own vite.config.ts and the production bundle never see it). Every command
// answers with the board's sample data (mock-data.ts); covers come from the dev server's /__kmock/ folder.
// URL switches: ?theme=graphite|paper|…  ?layout=overview|shelf|stats  ?colour=lime|…  ?empty=1  ?ws=1  ?long=1
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { buildMock } from "./mock-data";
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
  const calls: [string, unknown][] = [];
  const unknown = new Set<string>();
  const words: Word[] = data.words;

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
        case "peer_status": return { enabled: false, syncing: [], peers: [], pairing: null };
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
  w.__KMOCK__ = { calls, unknown, settings, data };
}
