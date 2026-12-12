// Home (the start page, 2026-12-05): the shape of `home_dashboard` (Rust: src-tauri/src/home.rs, the contract in
// Documents\OS\active\katana\dashboard-build.md) and the arithmetic every card does with it, kept free of React so
// `npm test` checks it. The look is the approved board (katana-dashboard.html, v5).

/** [start ms, end ms, where, book id (null: a device's book that isn't on this PC)] */
export type Sitting = [number, number, "pc" | "device", number | null];
/** A book in one of Home's lists (being read, recently opened, almost done, up next). */
export type HomeItem = {
  bookId: number;
  title: string;
  author: string | null;
  format: string;
  fraction: number | null;
  openedAt: number | null;
  /** "pc", or the paired device's name */
  lastDevice: string;
  secsLeft: number | null;
};
export type HomeContinue = HomeItem & {
  size: number;
  /** a PDF's, comic's or DjVu book's page (from 1); null for EPUB, MOBI... */
  page: number | null;
  pages: number | null;
  lastAt: number | null;
  /** where it stood when `bookDays` began (0: first read inside them); null when not known */
  startFraction: number | null;
};
/** A book added lately: when, and its size. */
export type HomeAdded = HomeItem & { addedAt: number; size: number };
export type TopBook = { bookId: number; title: string; seconds: number };
/** The last 30 days, or this year so far. `change` is the percent against the span before (11.2 = +11%). */
export type HomePeriod = { seconds: number; pages: number; finished: number; change: number | null; topBooks: TopBook[] };
export type HomeDash = {
  at: number;
  today: string;
  goal: { minutes: number; todaySeconds: number };
  streak: { days: number; best: number };
  week: {
    seconds: number;
    pcSeconds: number;
    deviceSeconds: number;
    lastWeekSeconds: number;
    pages: number;
    sittings: number;
    avgSittingSeconds: number;
    /** Monday..Sunday of this week: [day, PC seconds, device seconds] */
    days: [string, number, number][];
  };
  todayDetail: { seconds: number; pages: number; firstAt: number | null; sittings: Sitting[] };
  /** this year's reading days (seconds > 0), oldest first */
  year: { year: number; days: [string, number][] };
  /** January..December of this year, seconds */
  months: number[];
  /** 0..23, this year */
  hours: number[];
  /** Monday..Sunday, this year */
  weekdays: number[];
  continue: HomeContinue | null;
  /** the "continue" book's last 14 days, oldest first: [day, PC seconds, device seconds, sittings, share at the day's end] */
  bookDays: [string, number, number, number, number | null][];
  reading: HomeItem[];
  recent: HomeItem[];
  almostDone: HomeItem[];
  upNext: HomeItem[];
  topWeek: TopBook[];
  finished: { year: number; month: number; week: number };
  /** `kinds` (round 2): [kind ("Fiction", "Non-fiction", "Unsorted", "Comics"), books, bytes], for the pie's Books */
  library: { books: number; bytes: number; authors: number; gone: number; formats: [string, number, number][]; kinds?: [string, number, number][]; kindsPending?: number };
  /** `latest` (round 3): the last three things kept, his own words only (a note, or "word · meaning") */
  kept: { highlights: number; words: number; notes: number; latest?: KeptItem[] };
  /** the 14 days ending today, oldest first: [day, 24 x seconds by hour] */
  twoWeekHours: [string, number[]][];
  /** the last 7 days, oldest first, with their sittings */
  weekSittings: [string, Sitting[]][];
  /** the last 30 days, oldest first: [day, PC seconds, device seconds, pages, sittings] */
  recentDays: [string, number, number, number, number][];
  periods: { month: HomePeriod; year: HomePeriod };
  /** the Local folder's path ("D:\\Books"; several joined by " + "), null with none */
  libraryPath: string | null;
  /** the 8 books added last, newest first */
  recentlyAdded: HomeAdded[];
  /** (round 2) this PC and the devices linked to it */
  devices?: HomeDevice[];
  /** (round 2) the last 7 days, oldest first: [day, seconds], for the goal card */
  goalDays?: [string, number][];
};
/** Something kept lately: a note (his words; `kind` its kind) or a word ("word · meaning"). */
export type KeptItem = { type: "note" | "word"; id: number; kind: string | null; text: string; bookId: number | null; chapter: string | null };
export type HomeDevice = { id: string; name: string; kind: "pc" | "phone"; lastSeenAt: number | null; online: boolean };

export type Layout = "overview" | "shelf" | "stats";
export type Colour = "lime" | "ocean" | "rose" | "ember" | "violet" | "mono";
export type Period = "week" | "month" | "year";

export const LAYOUTS: Record<Layout, { n: string; s: string }> = {
  overview: { n: "Overview", s: "Figures first, then your book, then every chart." },
  shelf: { n: "Shelf", s: "Your books first, figures in a slim side rail." },
  stats: { n: "Stats", s: "The charts big, for looking back." },
};
/** The six colours: [name, goal gradient (3), accent dark/light, heat dark/light, phone dark/light, highlight dark/light]. */
export const COLOURS: Record<Colour, [string, [string, string, string], [string, string], [string, string], [string, string], [string, string]]> = {
  lime: ["Lime", ["#7fd35a", "#2f8f2a", "#17561a"], ["#c8f26a", "#7cb518"], ["#ff7ab8", "#ff7ab8"], ["#ff9a3c", "#f07a12"], ["#3d6bff", "#3d6bff"]],
  ocean: ["Ocean", ["#6fb4ff", "#2563eb", "#13307a"], ["#7cc4ff", "#1f78d1"], ["#4fa3ff", "#2b7fe0"], ["#ff9a3c", "#f07a12"], ["#c8f26a", "#6aa214"]],
  rose: ["Rose", ["#ff9cc8", "#e0457f", "#7a1440"], ["#ff9cc8", "#d63a7d"], ["#ff6f91", "#e0457f"], ["#ffb347", "#e8860c"], ["#8b7bff", "#6d5ce8"]],
  ember: ["Ember", ["#ffbd6b", "#ea6a1f", "#7a2a0c"], ["#ffbd6b", "#d9620f"], ["#ff8a3d", "#e8620c"], ["#b79cff", "#7b5ce0"], ["#59dde6", "#14a7b3"]],
  violet: ["Violet", ["#c3adff", "#7048e8", "#2e1a78"], ["#c3adff", "#6d43e0"], ["#a385ff", "#7b5ce0"], ["#ff9a3c", "#f07a12"], ["#ffd84d", "#c99a00"]],
  mono: ["Mono", ["#77777d", "#3a3a40", "#1b1b1e"], ["#f3f1ed", "#111113"], ["#bdbab4", "#6f6c67"], ["#8d8a85", "#9a9792"], ["#f3f1ed", "#111113"]],
};
export const isLayout = (v: unknown): v is Layout => v === "overview" || v === "shelf" || v === "stats";
export const isColour = (v: unknown): v is Colour => typeof v === "string" && v in COLOURS;

// ---------- words for numbers and times ----------

/** Minutes as the board writes them: "25 m", "1 h 04 m", "2 h", "150 h". */
export function fmtHM(minutes: number): string {
  const m = Math.round(Math.max(0, minutes)), h = Math.floor(m / 60), r = m % 60;
  if (h >= 100) return `${h} h`;
  if (!h) return `${r} m`;
  return r ? `${h} h ${String(r).padStart(2, "0")} m` : `${h} h`;
}
/** Seconds the same way. */
export const hm = (secs: number) => fmtHM(secs / 60);
export const fmtInt = (n: number) => Math.round(n).toLocaleString("en-US");

/** "48.2 GB", "0.9 GB", "512 MB", "12 KB". */
export function fmtBytes(b: number): string {
  if (b >= 0.1e9) return `${(b / 1e9).toFixed(1)} GB`;
  if (b >= 1e6) return `${Math.round(b / 1e6)} MB`;
  return `${Math.max(1, Math.round(b / 1e3))} KB`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WD = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const WD_LONG = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export { MONTHS, MONTHS_LONG };

/** "2026-12-05" as a local date. */
export const parseDay = (day: string) => { const [y, m, d] = day.split("-").map(Number); return new Date(y, (m || 1) - 1, d || 1); };
export const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const addDays = (day: string, n: number) => { const d = parseDay(day); d.setDate(d.getDate() + n); return dayKey(d); };
/** Monday 0 .. Sunday 6. */
export const weekdayOf = (day: string) => (parseDay(day).getDay() + 6) % 7;
/** "Sat 5 Dec" */
export const dayLabel = (day: string) => { const d = parseDay(day); return `${WD[(d.getDay() + 6) % 7]} ${d.getDate()} ${MONTHS[d.getMonth()]}`; };
/** "Sat 5" */
export const dayShort = (day: string) => { const d = parseDay(day); return `${WD[(d.getDay() + 6) % 7]} ${d.getDate()}`; };
/** "07:49" */
export const clock = (ms: number) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };

/** "Good morning" (5 to 12), "Good afternoon" (to 6 pm), "Good evening". */
export const greeting = (hour: number) => (hour >= 5 && hour < 12 ? "Good morning" : hour >= 12 && hour < 18 ? "Good afternoon" : "Good evening");

/** "just now", "12 min ago", "2 h ago" (today), "yesterday", "Tue" (this past week), "26 Nov". */
export function agoShort(ms: number | null, now: number): string {
  if (!ms) return "";
  const s = (now - ms) / 1000, d = new Date(ms), t = new Date(now);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (d.toDateString() === t.toDateString()) return `${Math.round(s / 3600)} h ago`;
  const y = new Date(now); y.setDate(t.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return "yesterday";
  if (s < 6 * 86400) return WD[(d.getDay() + 6) % 7];
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() !== t.getFullYear() ? ` ${d.getFullYear()}` : ""}`;
}

// ---------- devices ----------

/** "this PC", or the device's name as it sent it. */
export const deviceName = (d: string) => (!d || d === "pc" ? "this PC" : d);
export const isPc = (d: string) => !d || d === "pc";
/** The paired phone's name, from wherever a book was last read on it; null when no book came from a device. */
export function phoneName(h: HomeDash): string | null {
  for (const b of [h.continue, ...h.reading, ...h.recent, ...h.almostDone, ...h.upNext]) if (b && !isPc(b.lastDevice)) return b.lastDevice;
  return null;
}
/** Whether anything was ever read on a phone (a name heard, or phone time this week). */
export const hasPhone = (h: HomeDash) => !!phoneName(h) || h.week.deviceSeconds > 0 || h.todayDetail.sittings.some((s) => s[2] === "device");

// ---------- periods: Week (Monday to today), 30 days (today and the 29 before), Year (this year so far) ----------

export const PERIOD_NAME: Record<Period, string> = { week: "this week", month: "last 30 days", year: "this year" };
export const PERIOD_BUTTON: Record<Period, string> = { week: "Week", month: "30 days", year: "Year" };

/** "+18% vs last week", "-5% vs last month", or null when there's nothing to compare with. */
export function change(now: number, before: number | null, vs: string): { text: string; up: boolean } | null {
  if (before == null) return null;
  if (before <= 0) return now > 0 ? { text: `none ${vs}`, up: true } : null;
  const p = Math.round(((now - before) / before) * 100);
  return { text: `${p >= 0 ? "+" : "−"}${Math.abs(p)}% vs ${vs}`, up: p >= 0 };
}
/** The same from a share the Desk worked out (0.11 = +11%). */
export function changeOf(percent: number | null | undefined, vs: string): { text: string; up: boolean } | null {
  if (percent == null || !isFinite(percent)) return null;
  const p = Math.round(percent);
  return { text: `${p >= 0 ? "+" : "−"}${Math.abs(p)}% vs ${vs}`, up: p >= 0 };
}

const daySecs = (h: HomeDash) => new Map(h.year.days);
/** The last 30 days by day: [PC, device, pages, sittings]. */
export const recentMap = (h: HomeDash) => new Map(h.recentDays.map(([d, a, b, p, n]) => [d, [a, b, p, n] as [number, number, number, number]]));

/** Values in up to `n` bars, each the sum of a run of days, oldest first. */
function bars(v: number[], n: number): number[] {
  const per = Math.max(1, Math.ceil(v.length / n)), out: number[] = [];
  for (let i = 0; i < v.length; i += per) out.push(v.slice(i, i + per).reduce((a, b) => a + b, 0));
  return out;
}

export type PeriodView = {
  name: string;
  seconds: number;
  change: { text: string; up: boolean } | null;
  pages: number;
  pagesChange: { text: string; up: boolean } | null;
  daysRead: number;
  daysSoFar: number;
  finished: number;
  /** small bars for the figure cards, oldest first; `hi` is today's (or this month's) bar */
  spark: number[];
  /** the pages turned the same way (null for the year: pages aren't kept by month) */
  pagesSpark: number[] | null;
  hi: number;
  top: TopBook[];
  /** PC against phone: the period's own, or (the year, whose split isn't kept) the last 30 days' */
  split: { name: string; pc: number; dev: number; sittings: number; pages: number };
};

/** PC, phone, sittings and pages over the last 30 days. */
function split30(h: HomeDash) {
  const r = h.recentDays;
  return { name: PERIOD_NAME.month, pc: r.reduce((s, x) => s + x[1], 0), dev: r.reduce((s, x) => s + x[2], 0), sittings: r.reduce((s, x) => s + x[4], 0), pages: r.reduce((s, x) => s + x[3], 0) };
}

export function periodView(h: HomeDash, per: Period): PeriodView {
  const today = h.today, rmap = recentMap(h);
  if (per === "week") {
    const days = h.week.days.filter(([d]) => d <= today);
    // last week's pages, Monday to the same weekday (the 30 days hold them)
    const monday = h.week.days[0]?.[0] ?? addDays(today, -weekdayOf(today));
    let lastPages: number | null = 0;
    for (let i = 0; i < days.length; i++) {
      const x = rmap.get(addDays(monday, i - 7));
      if (!x) { lastPages = null; break; }
      lastPages += x[2];
    }
    return {
      name: PERIOD_NAME.week,
      seconds: h.week.seconds,
      change: change(h.week.seconds, h.week.lastWeekSeconds, "last week"),
      pages: h.week.pages,
      pagesChange: change(h.week.pages, lastPages, "last week"),
      daysRead: days.filter(([, a, b]) => a + b > 0).length,
      daysSoFar: Math.max(1, days.length),
      finished: h.finished.week,
      spark: days.map(([, a, b]) => a + b),
      pagesSpark: days.map(([d]) => rmap.get(d)?.[2] ?? 0),
      hi: Math.max(0, days.length - 1),
      top: h.topWeek,
      split: { name: PERIOD_NAME.week, pc: h.week.pcSeconds, dev: h.week.deviceSeconds, sittings: h.week.sittings, pages: h.week.pages },
    };
  }
  if (per === "month") {
    const p = h.periods.month, r = h.recentDays;
    const spark = bars(r.map((x) => x[1] + x[2]), 10);
    return {
      name: PERIOD_NAME.month,
      seconds: p.seconds,
      change: changeOf(p.change, "the 30 before"),
      pages: p.pages,
      pagesChange: null,
      daysRead: r.filter((x) => x[1] + x[2] > 0).length,
      daysSoFar: Math.max(1, r.length),
      finished: p.finished,
      spark,
      pagesSpark: bars(r.map((x) => x[3]), 10),
      hi: Math.max(0, spark.length - 1),
      top: p.topBooks,
      split: split30(h),
    };
  }
  const p = h.periods.year, m = parseDay(today).getMonth();
  const doy = Math.round((parseDay(today).getTime() - new Date(parseDay(today).getFullYear(), 0, 1).getTime()) / 86_400_000) + 1;
  return {
    name: PERIOD_NAME.year,
    seconds: p.seconds,
    change: changeOf(p.change, String(h.year.year - 1)),
    pages: p.pages,
    pagesChange: null,
    daysRead: h.year.days.filter(([, v]) => v > 0).length,
    daysSoFar: doy,
    finished: p.finished,
    spark: h.months.slice(0, m + 1),
    pagesSpark: null,
    hi: m,
    top: p.topBooks,
    split: split30(h),
  };
}

// ---------- the dot matrix: reading time, stacked squares ----------

export type DotCol = {
  label: string;
  /** the tooltip's name for the column */
  full: string;
  pc: number;
  dev: number;
  total: number;
  /** PC and phone apart (else one colour for both) */
  split: boolean;
  /** last week, drawn faint */
  dim: boolean;
  future: boolean;
  /** the day a click opens in the Journal (null for a month) */
  day: string | null;
};
export type Dots = { cols: DotCol[]; unit: number; top: [string, string, string]; split: boolean; dim: boolean };

/** Minutes per square, so the biggest column fits in 12: 10 min a square for days, 1 h for months, more when needed. */
export function squareUnit(maxMin: number, base: number): number {
  const steps = base >= 60 ? [60, 120, 180, 300, 600] : [10, 15, 20, 30, 60, 90, 120];
  return steps.find((u) => maxMin / u <= 12) ?? steps[steps.length - 1];
}

export function dotColumns(h: HomeDash, per: Period): Dots {
  const today = h.today, secs = daySecs(h), rmap = recentMap(h);
  let cols: DotCol[] = [];
  if (per === "week") {
    const monday = h.week.days[0]?.[0] ?? addDays(today, -weekdayOf(today));
    // last week, faint (PC and phone apart from the 30 days), then this week
    for (let i = 7; i > 0; i--) {
      const d = addDays(monday, -i), x = rmap.get(d);
      if (x) cols.push({ label: WD[weekdayOf(d)].slice(0, 2), full: dayLabel(d), pc: x[0], dev: x[1], total: x[0] + x[1], split: true, dim: true, future: false, day: d });
      else cols.push({ label: WD[weekdayOf(d)].slice(0, 2), full: dayLabel(d), pc: 0, dev: 0, total: secs.get(d) ?? 0, split: false, dim: true, future: false, day: d });
    }
    for (const [d, pc, dev] of h.week.days) cols.push({ label: WD[weekdayOf(d)].slice(0, 2), full: dayLabel(d), pc, dev, total: pc + dev, split: true, dim: false, future: d > today, day: d });
  } else if (per === "month") {
    // the last 30 days, PC and phone apart
    for (const [d, pc, dev] of h.recentDays) cols.push({ label: String(parseDay(d).getDate()), full: dayLabel(d), pc, dev, total: pc + dev, split: true, dim: false, future: false, day: d });
  } else {
    const m = parseDay(today).getMonth();
    cols = h.months.slice(0, 12).map((s, i) => ({ label: MONTHS[i][0], full: `${MONTHS_LONG[i]}${i === m ? " so far" : ""}`, pc: 0, dev: 0, total: s, split: false, dim: false, future: i > m, day: null }));
  }
  const base = per === "year" ? 60 : 10;
  const unit = squareUnit(Math.max(0, ...cols.map((c) => c.total / 60)), base);
  const top: [string, string, string] = [fmtHM(unit * 12), fmtHM(unit * 6), "0"];
  return { cols, unit, top, split: cols.some((c) => c.split && !c.future), dim: cols.some((c) => c.dim) };
}

/** A column's squares from the bottom: how many PC, phone, or (one colour) both, at most 12; a little reading shows one. */
export function squares(c: DotCol, unit: number): { pc: number; dev: number; all: number } {
  const n = (s: number) => (s <= 0 ? 0 : Math.max(1, Math.round(s / 60 / unit)));
  if (!c.split) return { pc: 0, dev: 0, all: Math.min(12, n(c.total)) };
  const pc = Math.min(12, n(c.pc));
  return { pc, dev: Math.min(12 - pc, n(c.dev)), all: 0 };
}

// ---------- when you read: two weeks of days across, two-hour slots down (the board's grid) ----------

/** The slots' names from 6 am; the last one runs on to 6 am, so no hour is left out. */
export const HEAT_SLOTS = ["6 am", "8 am", "10 am", "12 pm", "2 pm", "4 pm", "6 pm", "8 pm", "10 pm", "12 am", "2 am"];
export const HEAT_SHORT = ["6", "8", "10", "12", "14", "16", "18", "20", "22", "0", "2"];
export const slotName = (r: number) => `${HEAT_SLOTS[r]}–${r >= HEAT_SLOTS.length - 1 ? "6 am" : HEAT_SLOTS[r + 1]}`;
/** A slot's hours: two from 6 am on, the last 2 am to 6 am. Midnight on belongs to the next morning, so a day's
 *  column runs 6 am to 6 am, as the sittings do. */
const slotHours = (r: number) => (r >= 10 ? [2, 3, 4, 5] : [(6 + 2 * r) % 24, (7 + 2 * r) % 24]);
export type HeatDay = { day: string; future: boolean; slots: number[] };
export type HeatGrid = { days: HeatDay[]; rowSum: number[]; daySum: number[]; total: number };
export function twoWeekGrid(h: HomeDash): HeatGrid {
  const rowSum = Array(HEAT_SLOTS.length).fill(0), daySum: number[] = [];
  // the board's two weeks: last week's Monday to this Sunday, from the 14 days ending today
  const byDay = new Map(h.twoWeekHours), none: number[] = [];
  const monday = addDays(h.today, -weekdayOf(h.today) - 7);
  const days = Array.from({ length: 14 }, (_, i) => addDays(monday, i)).map((day) => {
    const hrs = byDay.get(day) ?? none, future = day > h.today, next = byDay.get(addDays(day, 1));
    const slots = HEAT_SLOTS.map((_, r) => slotHours(r).reduce((s, x) => s + ((r >= 9 ? next?.[x] : hrs[x]) ?? 0), 0));
    daySum.push(future ? 0 : slots.reduce((a, b) => a + b, 0));
    if (!future) slots.forEach((v, r) => (rowSum[r] += v));
    return { day, future, slots };
  });
  return { days, rowSum, daySum, total: rowSum.reduce((a, b) => a + b, 0) };
}
/** A slot's colour strength as the board mixes it: 20% plus 2% a minute, full at 40 minutes. */
export const heatMix = (secs: number) => (secs <= 0 ? 0 : Math.round(20 + Math.min(80, (secs / 60) * 2)));
/** Read off the grid: the busiest two hours, the busiest day, how much after 8 pm and before noon. */
export function gridReadOff(g: HeatGrid): { busiest: string; day: string; night: number; morning: number } | null {
  if (g.total <= 0) return null;
  const top = g.rowSum.indexOf(Math.max(...g.rowSum)), dTop = g.daySum.indexOf(Math.max(...g.daySum));
  const night = g.rowSum.slice(7).reduce((a, b) => a + b, 0), morn = g.rowSum.slice(0, 3).reduce((a, b) => a + b, 0);
  return { busiest: slotName(top), day: dayShort(g.days[dTop].day), night: Math.round((night / g.total) * 100), morning: Math.round((morn / g.total) * 100) };
}

// ---------- the year grid ----------

export type YearCell = { day: string; secs: number; future: boolean };
/** The last `weeks` weeks of this year as columns (Monday at the top), ending this week, and where each month starts. */
export function yearGrid(h: HomeDash, weeks: number): { cols: YearCell[][]; months: { col: number; name: string }[]; weeks: number } {
  const today = h.today, secs = daySecs(h), jan1 = `${h.year.year}-01-01`;
  const thisMonday = addDays(today, -weekdayOf(today));
  const firstMonday = addDays(jan1, -weekdayOf(jan1));
  const maxWeeks = Math.round((parseDay(thisMonday).getTime() - parseDay(firstMonday).getTime()) / (7 * 86_400_000)) + 1;
  const n = Math.max(1, Math.min(weeks, maxWeeks));
  const cols: YearCell[][] = [], months: { col: number; name: string }[] = [];
  for (let w = 0; w < n; w++) {
    const mon = addDays(thisMonday, -7 * (n - 1 - w)), col: YearCell[] = [];
    for (let r = 0; r < 7; r++) {
      const d = addDays(mon, r);
      if (d < jan1) col.push({ day: d, secs: -1, future: false });
      else col.push({ day: d, secs: secs.get(d) ?? 0, future: d > today });
    }
    cols.push(col);
    // a month's name over the week its 1st falls in (and the first column)
    const firstOf = col.find((c) => c.day.endsWith("-01") && c.day >= jan1);
    if (firstOf) months.push({ col: w, name: MONTHS[parseDay(firstOf.day).getMonth()] });
    else if (w === 0) months.push({ col: 0, name: MONTHS[parseDay(addDays(mon, 6)).getMonth()] });
  }
  // the first column's name can't crowd the next one
  if (months.length > 1 && months[1].col - months[0].col < 3) months.shift();
  return { cols, months, weeks: n };
}

/** What the hours and weekdays say: the busiest two hours, the busiest day, how much after 8 pm and before noon. */
export function readOff(hours: number[], weekdays: number[]): { busiest: string; day: string; night: number; morning: number } | null {
  const tot = hours.reduce((a, b) => a + b, 0);
  if (tot <= 0) return null;
  let best = 0, at = 0;
  for (let i = 0; i < 24; i++) { const s = hours[i] + hours[(i + 1) % 24]; if (s > best) { best = s; at = i; } }
  const h12 = (x: number) => { const k = ((x % 24) + 24) % 24; return `${k % 12 || 12} ${k < 12 ? "am" : "pm"}`; };
  const night = [20, 21, 22, 23, 0, 1, 2, 3].reduce((s, i) => s + hours[i], 0);
  const morning = [4, 5, 6, 7, 8, 9, 10, 11].reduce((s, i) => s + hours[i], 0);
  const wd = weekdays.indexOf(Math.max(...weekdays));
  return { busiest: `${h12(at)}–${h12(at + 2)}`, day: WD_LONG[Math.max(0, wd)], night: Math.round((night / tot) * 100), morning: Math.round((morning / tot) * 100) };
}

// ---------- the continue book's days ----------

export type BookDaysView = {
  cols: { day: string; pc: number; dev: number; sittings: number; frac: number | null }[];
  daysRead: number;
  avgSitting: number;
  /** the column height's top, seconds */
  maxSecs: number;
  /** how far in the line's top is (a share) */
  maxFrac: number;
  last: number | null;
  /** how far it moved in these two weeks, from the end of the day before the first day read */
  gain: number | null;
  firstDay: string | null;
};
/** `start`/`now`: where the book stood when the days began and where it is now (else the line's own ends). */
export function bookDaysView(bd: HomeDash["bookDays"], start: number | null = null, now: number | null = null): BookDaysView {
  const cols = bd.map(([day, pc, dev, sittings, frac]) => ({ day, pc, dev, sittings, frac }));
  const read = cols.filter((c) => c.pc + c.dev > 0);
  const sit = read.reduce((s, c) => s + c.sittings, 0), tot = read.reduce((s, c) => s + c.pc + c.dev, 0);
  // the line carries each day's place on to the next day with none
  let carry: number | null = null;
  for (const c of cols) { if (c.frac == null) c.frac = carry; else carry = c.frac; }
  const fr = cols.map((c) => c.frac ?? 0), last = cols.length ? cols[cols.length - 1].frac : null;
  const firstIdx = cols.findIndex((c) => c.pc + c.dev > 0);
  const base = firstIdx > 0 ? cols[firstIdx - 1].frac : firstIdx === 0 ? null : null;
  const top = Math.max(0.1, ...fr);
  return {
    cols,
    daysRead: read.length,
    avgSitting: sit ? tot / sit : 0,
    maxSecs: Math.max(3600, ...cols.map((c) => c.pc + c.dev)),
    maxFrac: Math.min(1, Math.ceil(top * 10) / 10),
    last,
    gain: start != null && (now ?? last) != null ? Math.max(0, (now ?? last)! - start) : last != null && base != null ? Math.max(0, last - base) : null,
    firstDay: firstIdx >= 0 ? cols[firstIdx].day : null,
  };
}

// ---------- sittings on a day's line: 6 am to 6 am ----------

/** Where a sitting sits on its day's line (6 am to 6 am the next morning), as a left and width in %. */
export function sitBar(start: number, end: number): { left: number; width: number } {
  const d = new Date(start);
  const six = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 6).getTime() - (d.getHours() < 6 ? 86_400_000 : 0);
  const span = 86_400_000;
  const a = Math.max(0, Math.min(1, (start - six) / span)), b = Math.max(a, Math.min(1, (end - six) / span));
  return { left: a * 100, width: Math.max(0.9, (b - a) * 100) };
}
export const SIT_AXIS = ["6 am", "10 am", "2 pm", "6 pm", "10 pm", "2 am", "6 am"];

// ---------- streak ticks ----------

/** The streak card's arc: how many ticks (his best, 7 to 20) and how many lit. */
export function streakTicks(days: number, best: number): { n: number; on: number } {
  const b = Math.max(days, best);
  const n = Math.max(7, Math.min(20, b));
  return { n, on: b <= 20 ? Math.min(n, days) : Math.round((days / b) * n) };
}

// ---------- the library pie ----------

const COMIC = new Set(["CBZ", "CBR", "CB7", "CBT"]);
export const fmtName = (f: string) => (f.toLowerCase() === "djvu" ? "DjVu" : f.toUpperCase());
const noun = (f: string, n: number) => (COMIC.has(f.toUpperCase()) ? (n === 1 ? "comic" : "comics") : n === 1 ? "book" : "books");
export type LibPart = { name: string; bytes: number; count: number; share: number; detail: string; tip: string };
/** The formats by size, the three biggest and Other (the rest together), with their shares of the space. */
export function libraryParts(formats: [string, number, number][]): LibPart[] {
  const f = formats.filter(([, , b]) => b > 0).slice().sort((a, b) => b[2] - a[2]);
  const total = f.reduce((s, x) => s + x[2], 0);
  if (!total) return [];
  const top = f.length > 4 ? f.slice(0, 3) : f;
  const rest = f.length > 4 ? f.slice(3) : [];
  const parts: LibPart[] = top.map(([n, c, b]) => ({
    name: fmtName(n), bytes: b, count: c, share: b / total, detail: fmtBytes(b),
    tip: `${fmtInt(c)} ${fmtName(n)} ${noun(n, c)}`,
  }));
  if (rest.length) {
    const c = rest.reduce((s, x) => s + x[1], 0), b = rest.reduce((s, x) => s + x[2], 0);
    parts.push({ name: "Other", bytes: b, count: c, share: b / total, detail: fmtBytes(b), tip: `${fmtInt(c)} others: ${rest.map(([n, k]) => `${fmtName(n)} ${fmtInt(k)}`).join(", ")}` });
  }
  return parts;
}
/** A share as the label writes it: "72%", "<1%". */
export const pctLabel = (share: number) => (share > 0 && share < 0.005 ? "<1%" : `${Math.round(share * 100)}%`);

// ---------- months ----------

/** The month with the most reading so far, and whether it's this one. */
export function bestMonth(months: number[], current: number): { i: number; isNow: boolean } | null {
  const done = months.slice(0, current + 1);
  const max = Math.max(0, ...done);
  if (max <= 0) return null;
  const i = done.indexOf(max);
  return { i, isNow: i === current };
}

// ---------- an empty answer (a new library), for the first frame and the checks ----------

export function emptyHome(today: string): HomeDash {
  const monday = addDays(today, -weekdayOf(today));
  return {
    at: 0,
    today,
    goal: { minutes: 30, todaySeconds: 0 },
    streak: { days: 0, best: 0 },
    week: { seconds: 0, pcSeconds: 0, deviceSeconds: 0, lastWeekSeconds: 0, pages: 0, sittings: 0, avgSittingSeconds: 0, days: Array.from({ length: 7 }, (_, i) => [addDays(monday, i), 0, 0] as [string, number, number]) },
    todayDetail: { seconds: 0, pages: 0, firstAt: null, sittings: [] },
    year: { year: Number(today.slice(0, 4)), days: [] },
    months: Array(12).fill(0),
    hours: Array(24).fill(0),
    weekdays: Array(7).fill(0),
    continue: null,
    bookDays: [],
    reading: [],
    recent: [],
    almostDone: [],
    upNext: [],
    topWeek: [],
    finished: { year: 0, month: 0, week: 0 },
    library: { books: 0, bytes: 0, authors: 0, gone: 0, formats: [] },
    kept: { highlights: 0, words: 0, notes: 0 },
    twoWeekHours: Array.from({ length: 14 }, (_, i) => [addDays(today, i - 13), Array(24).fill(0)] as [string, number[]]),
    weekSittings: Array.from({ length: 7 }, (_, i) => [addDays(today, i - 6), []] as [string, Sitting[]]),
    recentDays: Array.from({ length: 30 }, (_, i) => [addDays(today, i - 29), 0, 0, 0, 0] as [string, number, number, number, number]),
    periods: { month: { seconds: 0, pages: 0, finished: 0, change: null, topBooks: [] }, year: { seconds: 0, pages: 0, finished: 0, change: null, topBooks: [] } },
    libraryPath: null,
    recentlyAdded: [],
  };
}

/** Whether anything at all was read (else the cards say how to start). */
export const anyReading = (h: HomeDash) => h.year.days.length > 0 || h.week.seconds > 0 || h.todayDetail.seconds > 0;

// ---------- round 2: the goal card's last seven days ----------

export type GoalWeek = {
  /** the last 7 days, oldest first (today last): [day, minutes] */
  days: [string, number][];
  met: number;
  /** days in a row the goal was met, up to today (today counts once it's met) */
  streak: number;
  /** minutes a day over the 7 */
  avg: number;
  /** today's minutes, and the minutes left to the goal */
  read: number;
  left: number;
  /** pages a minute lately (this week's), null when not known */
  pace: number | null;
};
export function goalWeek(h: HomeDash, goal: number): GoalWeek {
  const year = new Map(h.year.days);
  const gd = new Map(h.goalDays ?? []);
  const read = Math.round(h.goal.todaySeconds / 60);
  const secsOn = (d: string) => (d === h.today ? h.goal.todaySeconds : gd.get(d) ?? year.get(d) ?? 0);
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(h.today, i - 6);
    return [d, Math.round(secsOn(d) / 60)] as [string, number];
  });
  const met = days.filter(([, m]) => m >= goal).length;
  // the streak looks back as far as the year goes, not only the seven days
  let streak = read >= goal ? 1 : 0;
  for (let d = addDays(h.today, -1), n = 0; n < 400 && Math.round(secsOn(d) / 60) >= goal; d = addDays(d, -1), n++) streak++;
  const avg = Math.round(days.reduce((s, [, m]) => s + m, 0) / 7);
  const pace = h.week.seconds > 600 && h.week.pages > 0 ? h.week.pages / (h.week.seconds / 60) : null;
  return { days, met, streak, avg, read, left: Math.max(0, goal - read), pace };
}

// ---------- round 3: PC and phone, each day (or each month) ----------

/** This week's sittings on the PC and on the phone (board split(): "14 · 9"), counted from the last 7 days' sittings
 *  since Monday, which home.rs makes from the same list as week.sittings. null for the month and the year (the
 *  contract keeps only their totals) or when the two don't add up. */
export function sittingSplit(h: HomeDash, per: Period): [number, number] | null {
  const mon = h.week.days[0]?.[0];
  if (per !== "week" || !mon) return null;
  let pc = 0, dev = 0;
  for (const [d, list] of h.weekSittings) if (d >= mon) for (const s of list) s[2] === "device" ? dev++ : pc++;
  return pc + dev === h.week.sittings && pc + dev > 0 ? [pc, dev] : null;
}

export type MixBar = { label: string; full: string; pc: number; dev: number; future: boolean };
/** The mix bars under the PC and phone card: this week's days, or the last 30 days (the year keeps no split by month). */
export function mixBars(h: HomeDash, per: Period): { bars: MixBar[]; each: string } {
  if (per === "week") {
    return {
      each: "each day",
      bars: h.week.days.map(([d, pc, dev]) => ({ label: dayShort(d).slice(0, 3), full: dayLabel(d), pc, dev, future: d > h.today })),
    };
  }
  return {
    each: "each day",
    bars: h.recentDays.map(([d, pc, dev]) => ({ label: String(parseDay(d).getDate()) + " " + MONTHS[parseDay(d).getMonth()], full: dayLabel(d), pc, dev, future: d > h.today })),
  };
}
/** A bar's tooltip: "Tue 1 Dec · 70% PC, 30% phone", "… · nothing read", "… · not yet". */
export function mixTip(b: MixBar): string {
  const t = b.pc + b.dev;
  if (!t) return `${b.full} · ${b.future ? "not yet" : "nothing read"}`;
  const a = Math.round((b.pc / t) * 100);
  return `${b.full} · ${a}% PC, ${100 - a}% phone`;
}

// ---------- round 2: the pie's Books: how many books of each kind ----------

const KIND_ORDER = ["Fiction", "Non-fiction", "Comics", "Unsorted"];
const KIND_NOUN: Record<string, [string, string]> = {
  Fiction: ["fiction book", "fiction books"],
  "Non-fiction": ["non-fiction book", "non-fiction books"],
  Comics: ["comic or manga", "comics and manga"],
  Unsorted: ["book with no subject", "books with no subject in the file or in Project Gutenberg's catalog"],
};
export type KindPart = LibPart & { fill: number };
/** The kinds by count, biggest first; Unsorted always takes the faintest colour. */
export function kindParts(kinds: [string, number, number][] | undefined): KindPart[] {
  const k = (kinds ?? []).filter(([, c]) => c > 0);
  const total = k.reduce((s, x) => s + x[1], 0);
  if (!total) return [];
  const sorted = k.slice().sort((a, b) => b[1] - a[1] || KIND_ORDER.indexOf(a[0]) - KIND_ORDER.indexOf(b[0]));
  let next = 0;
  return sorted.map(([n, c, b]) => {
    const noun = KIND_NOUN[n] ?? [n.toLowerCase(), n.toLowerCase()];
    return { name: n, bytes: b, count: c, share: c / total, detail: fmtInt(c), tip: `${fmtInt(c)} ${c === 1 ? noun[0] : noun[1]}`, fill: n === "Unsorted" ? 3 : next++ };
  });
}

// ---------- round 3: what was kept lately ----------

/** A chapter short enough to show on Home ("ch. VII", "Prologue 4"); a long chapter title stays out (no spoilers). */
export function chapterTag(ch: string | null): string | null {
  const c = ch?.trim() ?? "";
  if (!c) return null;
  const m = /^(?:chapter|ch\.?)\s+([0-9]+|[ivxlcdm]+)\b\.?$/i.exec(c);
  if (m) return `ch. ${/^\d+$/.test(m[1]) ? m[1] : m[1].toUpperCase()}`;
  if (/^(prologue|epilogue|part|book|section|volume|vol\.?)\s+[0-9ivxlcdm]+$/i.test(c)) return c;
  if (/^[0-9ivxlcdm]+\.?$/i.test(c)) return `ch. ${c.replace(/\.$/, "")}`;
  return null;
}

/**
 * The goal card's "to go": about how many pages of the book being read the minutes left would be, at his pace in that
 * book (its pages to go over its time left) or else at this week's pace; never more than the pages it has left.
 */
export function goalPages(c: Pick<HomeContinue, "page" | "pages" | "secsLeft"> | null, left: number, weekPace: number | null): number | null {
  if (!c || left <= 0) return null;
  const toGo = c.page && c.pages ? Math.max(0, c.pages - c.page) : null;
  const pace = toGo != null && c.secsLeft ? toGo / (c.secsLeft / 60) : weekPace;
  if (!pace || !isFinite(pace)) return null;
  const n = Math.max(1, Math.round(left * pace));
  return toGo != null ? Math.min(n, toGo) : n;
}
