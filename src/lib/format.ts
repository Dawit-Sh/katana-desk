export const fmtSize = (bytes: number) => {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const mb = bytes / (1024 * 1024);
  return mb < 10 ? `${mb.toFixed(1)} MB` : `${Math.round(mb)} MB`;
};

/** 12-hour times, like 9:42 AM. */
export const fmtTime = (ms: number) =>
  new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

export const fmtDate = (ms: number) => {
  const d = new Date(ms);
  const now = new Date();
  const opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" };
  if (d.getFullYear() !== now.getFullYear()) opts.year = "numeric";
  return d.toLocaleDateString("en-GB", opts);
};

export const fmtWhen = (ms: number) => {
  const d = new Date(ms);
  const today = new Date();
  const y = new Date();
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return `Today, ${fmtTime(ms)}`;
  if (d.toDateString() === y.toDateString()) return `Yesterday, ${fmtTime(ms)}`;
  return fmtDate(ms);
};

export const plural = (n: number, one: string, many = one + "s") => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

export const progressLabel = (fraction: number | null, readable: boolean, format: string) => {
  if (!readable) return format.toUpperCase();
  if (fraction == null || fraction <= 0) return "Not started";
  if (fraction >= 0.995) return "Finished";
  const p = Math.round(fraction * 100);
  return p < 1 ? "Just started" : `${p}%`;
};

/** "just now", "2 min ago", "3 h ago", then the day. */
export const fmtAgo = (ms: number) => {
  const s = (Date.now() - ms) / 1000;
  if (s < 50) return "just now";
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 6 * 3600) return `${Math.round(s / 3600)} h ago`;
  return fmtWhen(ms);
};

export const fmtMb = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1048576).toFixed(1)} MB`);

/** how many books are on this PC, counted without a copy of the 25,000-book list (a store selector runs on every
 * store change: round 3 memory fix) */
export function localCount(books: readonly { source: string }[]): number {
  let n = 0;
  for (const b of books) if (b.source === "local") n++;
  return n;
}

const BY_ID = new WeakMap<readonly { id: number }[], Map<number, unknown>>();
/** The books (or any list with ids) by id, made once per list: Home, the Journal and Notes each made a new map of
 *  the whole library on every visit (round 3 memory fix). Read-only. */
export function byIdOf<T extends { id: number }>(list: readonly T[]): Map<number, T> {
  let m = BY_ID.get(list) as Map<number, T> | undefined;
  if (!m) {
    m = new Map(list.map((x) => [x.id, x]));
    BY_ID.set(list, m);
  }
  return m;
}
