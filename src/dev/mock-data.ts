// DEV ONLY (vite.mock.config.ts): the board's sample figures (katana-dashboard.html v5) as a `home_dashboard`
// answer, his real titles, covers and library sizes, and the store's library and words to go with them. Never
// imported by the app itself, so it never reaches the production bundle.
import type { Book, Folder } from "../lib/api";
import type { Word } from "../lib/words";
import { addDays, dayKey, emptyHome, parseDay, weekdayOf, type HomeAdded, type HomeDash, type HomeItem, type Sitting } from "../lib/home";

type B = { id: number; t: string; a: string; f: string; p: number; dev: "pc" | "ph" | ""; ago: number; size: number; left?: number; page?: [number, number] };
// [key]: id, title, author, format, % read, last device, days since opened, bytes, seconds left, [page, pages]
export const BOOKS: Record<string, B> = {
  clover: { id: 25777, t: "Clover v01", a: "Tetsuhiro Hirakawa", f: "cbz", p: 9, dev: "ph", ago: 0, size: 68.7e6, left: 4200, page: [20, 222] },
  boichi2: { id: 25776, t: "Boichi Original SF Short Story Collection v02", a: "Boichi", f: "cbz", p: 80, dev: "pc", ago: 1, size: 2.0e6, left: 600, page: [4, 5] },
  boichi1: { id: 25775, t: "Boichi Original SF Short Story Collection v01", a: "Boichi", f: "cbz", p: 30, dev: "pc", ago: 4, size: 92.8e6, left: 3900, page: [44, 147] },
  prince: { id: 40, t: "The Prince", a: "Niccolò Machiavelli", f: "epub", p: 28, dev: "pc", ago: 0, size: 0.5e6, left: 7800 },
  keaton: { id: 22, t: "Master Keaton v01", a: "Naoki Urasawa", f: "cbz", p: 17, dev: "pc", ago: 0, size: 546e6, left: 5100 },
  hotel: { id: 25774, t: "Hotel since 2079", a: "Boichi", f: "cbz", p: 94, dev: "ph", ago: 2, size: 8.1e6, left: 300 },
  zara: { id: 44, t: "Thus Spake Zarathustra", a: "Friedrich Nietzsche", f: "epub", p: 5, dev: "pc", ago: 5, size: 0.7e6, left: 30000 },
  sherlock: { id: 25, t: "The Complete Sherlock Holmes", a: "Arthur Conan Doyle", f: "epub", p: 1, dev: "pc", ago: 9, size: 52.1e6 },
  dracula: { id: 1, t: "Dracula", a: "Bram Stoker", f: "mobi", p: 2, dev: "ph", ago: 8, size: 0.6e6 },
  moby: { id: 18, t: "Moby Dick; or The Whale", a: "Herman Melville", f: "epub", p: 1, dev: "pc", ago: 10, size: 0.8e6 },
  uzumaki: { id: 25863, t: "Uzumaki 01", a: "Junji Ito", f: "cbr", p: 3, dev: "ph", ago: 7, size: 46.5e6 },
  harvard: { id: 16862, t: "The Harvard Classics 40: English Poetry I", a: "Charles W. Eliot", f: "epub", p: 18, dev: "pc", ago: 11, size: 0.4e6 },
  ghost: { id: 21653, t: "The Ghost", a: "William Douglas O'Connor", f: "epub", p: 0, dev: "", ago: -1, size: 0.1e6 },
};
const ON_GO = ["clover", "boichi2", "prince", "keaton", "hotel", "boichi1", "harvard", "zara", "uzumaki", "dracula", "moby", "sherlock"];
const RECENT = ["uzumaki", "clover", "boichi2", "boichi1", "hotel", "ghost", "harvard"];
const PHONE = "Galaxy A15";

/** [word, meaning, chapter (kept in the data, never shown), stage] — the board's sample words */
const WORDS: Record<string, [string, string, string, "new" | "ing" | "ed"][]> = {
  prince: [["principality", "a state ruled by a prince", "Chapter I", "ed"], ["republic", "a state ruled by its people, not by a prince", "Chapter I", "ed"], ["hereditary", "handed down from parent to child", "Chapter II", "ed"], ["dominions", "the lands a ruler holds", "Chapter III", "ing"], ["colonies", "settlements sent out to hold new land", "Chapter III", "ing"], ["successors", "those who come after and take over", "Chapter IV", "ed"], ["annexed", "added on to a state that already exists", "Chapter V", "ing"], ["innovator", "one who brings in a new order of things", "Chapter VI", "new"], ["fortune", "luck: what chance hands you", "Chapter VII", "ing"], ["wickedness", "evil done on purpose", "Chapter VIII", "new"], ["cruelties", "acts meant to cause pain", "Chapter VIII", "new"]],
  zara: [["superman", "the higher human Zarathustra teaches", "Prologue 3", "ing"], ["contempt", "scorn for what seems worthless", "Prologue 3", "new"], ["abyss", "a gap with no bottom", "Prologue 4", "new"], ["blink", "to shut the eyes for a moment", "Prologue 5", "ed"], ["rope-dancer", "a tightrope walker", "Prologue 6", "ed"]],
  dracula: [["calèche", "a light horse-drawn carriage", "Chapter 1", "new"], ["diligence", "a public stagecoach", "Chapter 1", "ing"], ["paprika", "red pepper powder", "Chapter 1", "ed"], ["crucifix", "a cross with the figure of Christ", "Chapter 1", "ed"]],
  moby: [["hypos", "low spirits, gloom", "Loomings", "new"], ["insular", "of an island; cut off", "Loomings", "ing"], ["reveries", "daydreams", "Loomings", "ed"]],
  sherlock: [["orderly", "a soldier who looks after an officer", "A Study in Scarlet 1", "ed"], ["jezail", "a long Afghan musket", "A Study in Scarlet 1", "new"], ["enteric", "of the gut, as in enteric fever", "A Study in Scarlet 1", "ing"]],
};

const at = (day: string, hh: number, mm = 0) => { const d = parseDay(day); d.setHours(hh, mm, 0, 0); return d.getTime(); };
/** a small fixed random: the same sample on every load */
function rng(seed: number) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32); }

export type Mock = { dash: HomeDash; books: Book[]; folders: Folder[]; words: Word[]; readingDays: { today: string; days: [string, number][] } };

export function buildMock(opts: { empty?: boolean; weekSittings?: boolean; long?: boolean } = {}): Mock {
  const now = Date.now();
  const today = dayKey(new Date(now));
  if (opts.empty) {
    const dash = emptyHome(today);
    dash.at = now;
    return { dash, books: [], folders: [], words: [], readingDays: { today, days: [] } };
  }
  const wd = weekdayOf(today);
  const monday = addDays(today, -wd);
  // this week, Monday..Sunday, minutes: 6 h 42 m, 4 h 17 m on the PC and 2 h 25 m on the phone (the board's week)
  const PC = [50, 70, 60, 25, 34, 18, 0], DEV = [30, 0, 20, 50, 38, 7, 0];
  const week = PC.map((m, i) => [addDays(monday, i), i <= wd ? m * 60 : 0, i <= wd ? DEV[i] * 60 : 0] as [string, number, number]);
  // last week: 5 h 40 m (so +18%), nothing on Thursday (the streak of 9 starts the day after)
  const LAST = [55, 45, 60, 0, 50, 70, 60];
  const daySecs = new Map<string, number>();
  for (let i = 0; i < 7; i++) daySecs.set(addDays(monday, i - 7), LAST[i] * 60);
  for (const [d, a, b] of week) if (a + b) daySecs.set(d, a + b);
  // the rest of the year: each month near the board's hours, about two days in three read
  const year = Number(today.slice(0, 4));
  const T = [6, 9, 7, 11, 8, 10, 12, 9, 13, 10, 14, 4.2];
  const r = rng(2026);
  const first = `${year}-01-01`;
  for (let m = 0; m < 12; m++) {
    const days: string[] = [];
    for (let d = new Date(year, m, 1); d.getMonth() === m; d.setDate(d.getDate() + 1)) {
      const k = dayKey(d);
      if (k < addDays(monday, -7) && k >= first) days.push(k);
    }
    if (!days.length) continue;
    const have = [...daySecs].filter(([k]) => Number(k.slice(5, 7)) === m + 1).reduce((s, [, v]) => s + v, 0);
    const left = Math.max(0, T[m] * 3600 - have);
    const w = days.map(() => (r() < 0.68 ? 0.3 + r() : 0));
    const tot = w.reduce((s, x) => s + x, 0) || 1;
    days.forEach((k, i) => { const v = Math.round((w[i] / tot) * left); if (v > 60) daySecs.set(k, v); });
  }
  // the last 30 days: [day, PC, phone, pages, sittings]; this week and last as above, the rest the board's month dots
  const weekMap = new Map(week.map(([d, a, b]) => [d, [a, b]]));
  const recentDays = Array.from({ length: 30 }, (_, i) => {
    const d = addDays(today, i - 29);
    let pc: number, dev: number;
    const w = weekMap.get(d);
    if (w) [pc, dev] = w;
    else if (d >= addDays(monday, -7)) { const v = daySecs.get(d) ?? 0; pc = Math.round(v * 0.6); dev = v - pc; }
    else { const x = (i * 7919) % 13; pc = Math.min(8, 2 + (x % 7)) * 600; dev = Math.max(0, ((x * 3) % 6) - 1) * 600; daySecs.set(d, pc + dev); }
    const t = pc + dev;
    return [d, pc, dev, Math.round((t / 60) * 3.2), t ? (pc ? 1 : 0) + (dev ? 1 : 0) + (t > 4800 ? 1 : 0) : 0] as [string, number, number, number, number];
  });
  const yearDays = [...daySecs].filter(([k, v]) => v > 0 && k >= first && k <= today).sort(([a], [b]) => (a < b ? -1 : 1));
  const months = Array(12).fill(0);
  const weekdays = Array(7).fill(0);
  for (const [k, v] of yearDays) { months[Number(k.slice(5, 7)) - 1] += v; weekdays[weekdayOf(k)] += v; }
  const total = months.reduce((s, x) => s + x, 0);
  const prof = [3, 1, 0.3, 0, 0, 0, 0.5, 4, 6, 3, 2, 2, 5, 4, 2, 2, 2, 3, 4, 5, 6, 10, 9, 5];
  const pt = prof.reduce((s, x) => s + x, 0);
  const hours = prof.map((x) => Math.round((x / pt) * total));

  const item = (k: string): HomeItem => {
    const b = BOOKS[k];
    const openedAt = b.ago < 0 ? null : b.ago === 0 ? now - (k === "clover" ? 2 : k === "keaton" ? 1 : 3) * 3_600_000 : at(addDays(today, -b.ago), 20, 10);
    return { bookId: b.id, title: b.t, author: b.a, format: b.f, fraction: b.p / 100, openedAt, lastDevice: b.dev === "ph" ? PHONE : "pc", secsLeft: b.left ?? null };
  };
  const c = BOOKS.clover;
  // Clover was started inside its two weeks, so "since you started"
  const cont = { ...item("clover"), size: c.size, page: c.page![0], pages: c.page![1], lastAt: now - 2 * 3_600_000, startFraction: 0 };
  // Clover's last 14 days: mostly on the phone
  const CP = [0, 0, 0, 0, 0, 18, 0, 0, 0, 0, 0, 0, 0, 0], CD = [0, 0, 20, 0, 0, 12, 0, 50, 55, 0, 0, 0, 45, 7];
  const CF: (number | null)[] = [null, null, 0.01, null, null, 0.03, null, 0.05, 0.07, null, null, null, 0.085, 0.09];
  const bookDays = CP.map((p, i) => [addDays(today, i - 13), p * 60, CD[i] * 60, (p ? 1 : 0) + (CD[i] ? 1 : 0), CF[i]] as [string, number, number, number, number | null]);
  const sit = (d: string, a: string, b: string, where: "pc" | "device", k: string | null): Sitting => {
    const [ah, am] = a.split(":").map(Number), [bh, bm] = b.split(":").map(Number);
    const end = at(d, bh, bm) + (bh < ah ? 86_400_000 : 0);
    return [at(d, ah, am), end, where, k ? BOOKS[k].id : null];
  };
  const todaySits = [sit(today, "07:49", "07:58", "pc", "prince"), sit(today, "12:40", "12:47", "device", "clover"), sit(today, "17:20", "17:29", "pc", "keaton")];
  const W: [string, string, "pc" | "device", string | null][][] = [
    [["09:10", "09:40", "pc", "prince"], ["21:30", "22:20", "device", "clover"]],
    [["07:50", "08:05", "pc", "zara"], ["13:00", "13:20", "device", "hotel"], ["22:10", "23:05", "device", "clover"]],
    [["08:00", "08:30", "pc", "prince"], ["18:40", "19:30", "pc", "keaton"]],
    [["12:30", "12:50", "device", null], ["20:00", "21:10", "pc", "boichi2"]],
    [["07:45", "08:10", "pc", "prince"], ["23:00", "00:20", "device", "hotel"]],
    [["10:15", "10:40", "pc", "keaton"], ["19:30", "20:15", "device", "clover"]],
  ];
  // when you read: the board's two weeks (its own fixed pattern, last week's Monday to this Sunday), minutes into the
  // first hour of each two-hour slot; from midnight on a slot sits in the next morning's hours, as the app reads them.
  // Sent as the API does: the 14 days ending today.
  const hrs = new Map(Array.from({ length: 15 }, (_, i) => [addDays(monday, i - 7), Array(24).fill(0) as number[]]));
  for (let c = 0; c < 14; c++)
    for (let r = 0; r < 11; r++) {
      const seed = (((r + 3) * (c + 5) * 2654435761) >>> 0) % 100;
      let m = (r >= 7 && r <= 9 ? seed % 45 : seed % 28) - (r === 0 || r === 10 ? 18 : 6);
      if (c === 1 && r >= 2 && r <= 6) m = 8 + (seed % 10);
      m = Math.max(0, m);
      const d = addDays(monday, c - 7);
      if (!m || d > today) continue;
      if (r < 9) hrs.get(d)![6 + 2 * r] += m * 60;
      else if (addDays(d, 1) <= today) hrs.get(addDays(d, 1))![r === 9 ? 0 : 2] += m * 60;
    }
  const twoWeekHours = Array.from({ length: 14 }, (_, i) => { const d = addDays(today, i - 13); return [d, hrs.get(d) ?? Array(24).fill(0)] as [string, number[]]; });
  const tops = (L: [string, number][]) => L.map(([k, m]) => ({ bookId: BOOKS[k].id, title: BOOKS[k].t, seconds: m * 60 }));
  const recentlyAdded: HomeAdded[] = RECENT.map((k, i) => ({ ...item(k), addedAt: now - (i + 1) * 86_400_000 + 3_600_000, size: BOOKS[k].size }));
  const dash: HomeDash = {
    at: now,
    today,
    goal: { minutes: 30, todaySeconds: 25 * 60 },
    streak: { days: 9, best: 14 },
    week: {
      seconds: week.reduce((s, [, a, b]) => s + a + b, 0),
      pcSeconds: week.reduce((s, [, a]) => s + a, 0),
      deviceSeconds: week.reduce((s, [, , b]) => s + b, 0),
      lastWeekSeconds: LAST.slice(0, wd + 1).reduce((s, x) => s + x * 60, 0),
      pages: 1284,
      sittings: 23,
      avgSittingSeconds: 17 * 60 + 29,
      days: week,
    },
    todayDetail: { seconds: 25 * 60, pages: 40, firstAt: todaySits[0][0], sittings: todaySits },
    year: { year, days: yearDays },
    months,
    hours,
    weekdays,
    continue: cont,
    bookDays,
    reading: ON_GO.map(item),
    recent: RECENT.filter((k) => BOOKS[k].ago >= 0).map(item),
    almostDone: ["hotel", "boichi2"].map(item),
    upNext: ["ghost"].map(item),
    topWeek: [["clover", 107], ["boichi2", 91], ["prince", 64], ["keaton", 42], ["hotel", 33]].map(([k, m]) => ({ bookId: BOOKS[k].id, title: BOOKS[k].t, seconds: (m as number) * 60 })),
    finished: { year: 41, month: 7, week: 2 },
    twoWeekHours,
    weekSittings: W.map((list, i) => {
      const d = addDays(today, i - 6);
      return [d, list.map(([a, b, where, k]) => sit(d, a, b, where, k))] as [string, Sitting[]];
    }).concat([[today, todaySits]]),
    recentDays,
    periods: {
      month: { seconds: recentDays.reduce((s, x) => s + x[1] + x[2], 0), pages: recentDays.reduce((s, x) => s + x[3], 0), finished: 7, change: 11.2, topBooks: tops([["clover", 380], ["boichi2", 302], ["prince", 255], ["keaton", 220], ["zara", 125]]) },
      year: { seconds: total, pages: 24900, finished: 41, change: 42.3, topBooks: tops([["clover", 840], ["prince", 660], ["boichi2", 570], ["sherlock", 480], ["keaton", 440]]) },
    },
    libraryPath: "D:\\Books",
    recentlyAdded,
    library: { books: 25428, bytes: 66.93e9, authors: 8032, gone: 1316, formats: [["CBZ", 206, 48.23e9], ["CBR", 35, 11.47e9], ["EPUB", 24873, 6.35e9], ["PDF", 306, 0.79e9], ["DJVU", 7, 0.0894e9], ["MOBI", 1, 0.0006e9]] },
    kept: { highlights: 48, words: 26, notes: 12 },
  };
  if (opts.long) {
    // the longest real titles everywhere, to prove nothing leaves its card
    const L = "Boichi Original SF Short Story Collection v02: The Complete Deluxe Edition with Extras";
    dash.continue = { ...cont, title: L, author: "Tetsuhiro Hirakawa and Many Others" };
    dash.topWeek = dash.topWeek.map((t) => ({ ...t, title: L }));
    dash.periods.month.topBooks = dash.periods.month.topBooks.map((t) => ({ ...t, title: L }));
    dash.periods.year.topBooks = dash.periods.year.topBooks.map((t) => ({ ...t, title: L }));
    dash.recentlyAdded = dash.recentlyAdded.map((x) => ({ ...x, title: L }));
    dash.reading = dash.reading.map((x) => ({ ...x, title: L }));
    dash.almostDone = dash.almostDone.map((x) => ({ ...x, title: L }));
    dash.upNext = dash.upNext.map((x) => ({ ...x, title: L }));
  }

  const folders: Folder[] = [{ id: 1, path: "D:\\Books", name: "Books", addedAt: at(addDays(today, -300), 9) }];
  const books: Book[] = Object.entries(BOOKS).map(([k, b]) => {
    const ri = RECENT.indexOf(k);
    const comic = b.f === "cbz" || b.f === "cbr";
    return {
      id: b.id,
      path: `D:\\Books\\${comic ? "Comics" : "Books"}\\${b.t.replace(/[:;?]/g, "")}.${b.f}`,
      folderId: 1,
      relDir: comic ? "Comics" : "Books",
      format: b.f,
      title: opts.long ? `${b.t}: The Complete Deluxe Edition with Extras` : b.t,
      author: b.a,
      size: b.size,
      cover: `covers/${b.id}.jpg`,
      addedAt: ri >= 0 ? now - (ri + 1) * 86_400_000 : now - (40 + b.id % 50) * 86_400_000,
      openedAt: b.ago < 0 ? null : b.ago === 0 ? now - 2 * 3_600_000 : at(addDays(today, -b.ago), 20, 10),
      location: null,
      fraction: b.p ? b.p / 100 : null,
      chapter: null,
      source: "local",
      grimmoryId: null,
      placeState: "clean",
      syncedAt: null,
    };
  });

  const words: Word[] = [];
  let n = 0;
  for (const [k, list] of Object.entries(WORDS)) {
    const b = BOOKS[k];
    list.forEach(([w, meaning, chapter, st], i) => {
      n++;
      const created = now - (30 - n) * 86_400_000;
      words.push({
        id: n,
        uuid: `mock-${n}`,
        word: w,
        headword: w,
        bookId: b.id,
        bookTitle: b.t,
        bookAuthor: b.a,
        sentence: null,
        chapter,
        cfi: `epubcfi(/6/${2 * (i + 2)}!/4/2)`,
        fraction: Math.max(0.001, (b.p / 100) * ((i + 0.5) / list.length)),
        pageLabel: null,
        meaning,
        pos: null,
        note: null,
        createdAt: created,
        updatedAt: created,
        reviewLevel: st === "new" ? 0 : st === "ing" ? 1 : 3,
        reviewDueAt: st === "ed" ? null : now,
        reviewedAt: st === "new" ? null : created + 86_400_000,
        learnedAt: st === "ed" ? created + 5 * 86_400_000 : null,
      });
    });
  }
  return { dash, books, folders, words, readingDays: { today, days: yearDays } };
}
