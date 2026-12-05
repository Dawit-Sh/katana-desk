// The Journal (round 3, 2026-12-05): four weeks of days (a calendar, and a page for each day: its sittings, books,
// the notes kept and the words looked up), Stats (Home's cards on a period) and Books (a sortable table). The shape of
// `journal` / `journal_books` (the contract in Documents\OS\active\katana\round3-build.md) and the arithmetic the page
// does with it, kept free of React so `npm test` checks it. The look is the approved board (katana-dashboard.html).
import { invoke } from "@tauri-apps/api/core";
import { addDays, dayKey, parseDay, weekdayOf, type Period, type Sitting } from "./home.ts";

/** `bookId` null: a book a phone read that isn't on this PC (then `title` is the phone's) */
export type JDayBook = { bookId: number | null; title: string | null; seconds: number; pages: number; devices: ("pc" | "device")[] };
/** a card with his own words made that day (never the passage) */
export type JKept = { id: number; kind: string; text: string; bookId: number; chapter: string | null };
export type JWord = { id: number | null; word: string; meaning: string; bookId: number | null };
export type JDay = {
  day: string;
  seconds: number;
  pcSeconds: number;
  deviceSeconds: number;
  pages: number;
  sittings: Sitting[];
  books: JDayBook[];
  /** the ids of the notes kept that day */
  notes: number[];
  /** those cards: his words, their kind and book */
  kept: JKept[];
  /** passages highlighted that day (a count only) */
  highlights: number;
  words: JWord[];
};
export type JRow = { bookId: number; title: string; author: string | null; seconds: number; pages: number; sittings: number; notes: number; words: number; lastAt: number; fraction: number | null };

type Raw = Record<string, unknown>;
const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : d);
const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const arr = (v: unknown, ...keys: string[]): Raw[] => {
  if (Array.isArray(v)) return v as Raw[];
  if (v && typeof v === "object") for (const k of keys) if (Array.isArray((v as Raw)[k])) return (v as Raw)[k] as Raw[];
  return [];
};
const where = (v: unknown): "pc" | "device" => (v === "pc" || v === "PC" || v == null || v === "" ? "pc" : "device");

export function normDay(r: Raw): JDay {
  const sittings: Sitting[] = arr(r.sittings).map((s) => {
    const x = s as unknown as unknown[];
    return Array.isArray(x)
      ? [num(x[0]), num(x[1]), where(x[2]), x[3] == null ? null : num(x[3])]
      : [num((s as Raw).start), num((s as Raw).end), where((s as Raw).device ?? (s as Raw).where), (s as Raw).bookId == null ? null : num((s as Raw).bookId)];
  });
  // a book read on the PC and on the phone may come as two rows: one row, both devices; a phone's book that isn't
  // here comes with no id, by its title
  const books = new Map<string, JDayBook>();
  for (const b of arr(r.books)) {
    const id = b.bookId == null ? null : num(b.bookId, -1);
    const title = str(b.title) || null;
    if ((id == null || id < 0) && !title) continue;
    const key = id != null && id >= 0 ? `#${id}` : `t:${title}`;
    const devs = Array.isArray(b.devices) ? (b.devices as unknown[]).map(where) : b.device === "both" ? (["pc", "device"] as const) : [where(b.device)];
    const x = books.get(key) ?? { bookId: id != null && id >= 0 ? id : null, title, seconds: 0, pages: 0, devices: [] };
    x.seconds += num(b.seconds);
    x.pages += num(b.pages);
    for (const d of devs) if (!x.devices.includes(d)) x.devices.push(d);
    books.set(key, x);
  }
  const pc = num(r.pcSeconds), dev = num(r.deviceSeconds);
  return {
    day: str(r.day),
    seconds: num(r.seconds, pc + dev),
    pcSeconds: pc,
    deviceSeconds: dev,
    pages: num(r.pages),
    sittings: sittings.sort((a, b) => a[0] - b[0]),
    books: [...books.values()].sort((a, b) => b.seconds - a.seconds),
    notes: (Array.isArray(r.notes) ? (r.notes as unknown[]) : []).map((x) => (typeof x === "object" && x ? num((x as Raw).id, -1) : num(x, -1))).filter((x) => x >= 0),
    kept: arr(r.kept).map((k) => ({ id: num(k.id, -1), kind: str(k.kind) || "hl", text: str(k.text), bookId: num(k.bookId, -1), chapter: str(k.chapter) || null })).filter((k) => k.id >= 0),
    highlights: num(r.highlights),
    words: arr(r.words).map((w) => ({ id: (w as Raw).id == null ? null : num((w as Raw).id), word: str(w.word), meaning: str(w.meaning), bookId: w.bookId == null ? null : num(w.bookId) })).filter((w) => w.word),
  };
}
/** The journal's days, oldest first, whatever shape the answer comes in ({days: [...]} or the list). */
export const normDays = (v: unknown) => arr(v, "days").map(normDay).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.day)).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));

export function normRow(r: Raw): JRow {
  return {
    bookId: num(r.bookId, num(r.id)),
    title: str(r.title) || "Untitled",
    author: str(r.author) || null,
    seconds: num(r.seconds),
    pages: num(r.pages),
    sittings: num(r.sittings),
    notes: num(r.notes),
    words: num(r.words),
    lastAt: num(r.lastAt),
    fraction: r.fraction == null ? null : num(r.fraction),
  };
}
export const normRows = (v: unknown) => arr(v, "rows", "books").map(normRow);

export const journal = {
  days: async (days = 28) => normDays(await invoke("journal", { days })),
  books: async (period: Period) => normRows(await invoke("journal_books", { period })),
  /** md: the days as one Markdown file (his notes and words, no passages); csv: every sitting of those days */
  export: (kind: "md" | "csv", path: string, days = 28) => invoke<unknown>("journal_export", { kind, path, days }),
};

// ---------- the calendar: four weeks, Monday to Sunday, the last row the one with today ----------

export type JCell = { day: string; date: number; secs: number; future: boolean; today: boolean };
export function calendar(today: string, days: JDay[]): JCell[] {
  const secs = new Map(days.map((d) => [d.day, d.seconds]));
  const first = addDays(today, -weekdayOf(today) - 21);
  return Array.from({ length: 28 }, (_, i) => {
    const day = addDays(first, i);
    return { day, date: parseDay(day).getDate(), secs: day > today ? 0 : secs.get(day) ?? 0, future: day > today, today: day === today };
  });
}
/** A day's dot: 6 px at the least, `max` px for the most read day of the four weeks (by area, so a square root). */
export const dotSize = (secs: number, most: number, max = 24) => (secs > 0 && most > 0 ? Math.round(6 + (max - 6) * Math.sqrt(Math.min(1, secs / most))) : 0);
/** "9 Nov – 6 Dec" */
export function spanLabel(cells: JCell[]): string {
  if (!cells.length) return "";
  const M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const a = parseDay(cells[0].day), b = parseDay(cells[cells.length - 1].day);
  return `${a.getDate()} ${M[a.getMonth()]} – ${b.getDate()} ${M[b.getMonth()]}`;
}

/** Days read in a row up to `today` (or yesterday, when today isn't read yet), from the days given. */
export function streakIn(days: JDay[], today: string): number {
  const s = new Map(days.map((d) => [d.day, d.seconds]));
  let d = (s.get(today) ?? 0) > 0 ? today : addDays(today, -1), n = 0;
  while ((s.get(d) ?? 0) > 0) {
    n++;
    d = addDays(d, -1);
  }
  return n;
}

/** How many days a journal answer should hold so `day` is in it (at least four weeks). */
export const daysToCover = (today: string, day: string | null) =>
  !day || day >= today ? 28 : Math.min(400, Math.max(28, Math.round((parseDay(today).getTime() - parseDay(day).getTime()) / 86_400_000) + 1));

// ---------- the day's page ----------

/** "Saturday", "5 December" */
export function dayHead(day: string): { weekday: string; date: string } {
  const d = parseDay(day);
  const W = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const M = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  return { weekday: W[d.getDay()], date: `${d.getDate()} ${M[d.getMonth()]}${d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : ""}` };
}
/** "PC", "phone", "PC and phone" */
export const devicesLabel = (d: ("pc" | "device")[], phone = "phone") => d.map((x) => (x === "pc" ? "PC" : phone)).join(" and ");

// ---------- the books table ----------

export type SortKey = "title" | "seconds" | "pages" | "sittings" | "notes" | "words" | "lastAt" | "fraction";
export const SORT_COLS: [SortKey, string][] = [
  ["title", "Book"],
  ["seconds", "Time"],
  ["pages", "Pages"],
  ["sittings", "Sittings"],
  ["notes", "Notes"],
  ["words", "Words"],
  ["lastAt", "Last read"],
  ["fraction", "Progress"],
];
export function sortRows(rows: JRow[], key: SortKey, dir: 1 | -1): JRow[] {
  return rows.slice().sort((a, b) => {
    const x = a[key], y = b[key];
    const c = typeof x === "string" || typeof y === "string" ? str(x).localeCompare(str(y), undefined, { sensitivity: "base" }) : (x ?? -1) - (y ?? -1);
    return c * dir || a.title.localeCompare(b.title);
  });
}
/** A new sort: the same column flips; a new one starts A to Z for the title, biggest first for the rest. */
export const nextSort = (cur: { key: SortKey; dir: 1 | -1 }, key: SortKey): { key: SortKey; dir: 1 | -1 } =>
  cur.key === key ? { key, dir: (cur.dir * -1) as 1 | -1 } : { key, dir: key === "title" ? 1 : -1 };

/** The Journal's line under its title. */
export function journalMeta(days: JDay[], today: string, cells: JCell[]) {
  const past = cells.filter((c) => !c.future);
  const read = past.filter((c) => c.secs > 0).length;
  const inAll = past.reduce((s, c) => s + c.secs, 0);
  return { past: past.length, read, inAll, streak: streakIn(days, today) };
}

/** The export menu: what each item makes (board EXPORTS.journal, as the Desk's journal_export writes them: the
 *  days in one Markdown file, not a file a day; no JSON). `to`: a folder or a file. */
export const JOURNAL_EXPORTS: { id: "md" | "csv" | "notes"; label: string; sub: string; saves: string; to: "folder" | "file"; ext?: string }[] = [
  { id: "md", label: "Journal · Markdown", sub: "The last four weeks, day by day", saves: "Saves the last four weeks as one Markdown file (each day's sittings, books, notes and words) where you pick", to: "file", ext: "md" },
  { id: "csv", label: "Reading log · CSV", sub: "One row per sitting", saves: "Saves every sitting of the last four weeks (day, start, end, minutes, device, book, author) as a CSV where you pick", to: "file", ext: "csv" },
  { id: "notes", label: "Notes · Markdown", sub: "One file per book", saves: "Saves your notes, one Markdown file per book, to a folder you pick", to: "folder" },
];

export const todayKey = () => dayKey(new Date());
