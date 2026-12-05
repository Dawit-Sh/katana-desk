// Notes (round 3, 2026-12-05): every highlight and note he keeps, as index cards with a kind and #tags, a few a day
// in Review, and the page around a passage in the peek. The shape of the Rust side's answers (src-tauri, the
// contract in Documents\OS\active\katana\round3-build.md) and the arithmetic the Notes page does with them, kept
// free of React so `npm test` checks it. The look is the approved board (katana-dashboard.html, round 3).
import { invoke } from "@tauri-apps/api/core";

/** A kind of note: Idea, Question... `hl` (Highlight) is the plain highlight and can't be removed. */
export type Kind = { id: string; name: string; color: string };
export const DEFAULT_KINDS: Kind[] = [
  { id: "idea", name: "Idea", color: "#ff8a6b" },
  { id: "insp", name: "Inspiration", color: "#ffd84d" },
  { id: "interp", name: "Interpretation", color: "#7cc4ff" },
  { id: "q", name: "Question", color: "#ff9cc8" },
  { id: "fact", name: "Fact", color: "#8fd9a8" },
  { id: "hl", name: "Highlight", color: "#b79cff" },
];
/** The colours Edit kinds offers (the six kinds' own, then six more). */
export const KIND_COLOURS = ["#ff8a6b", "#ffd84d", "#7cc4ff", "#ff9cc8", "#8fd9a8", "#b79cff", "#59dde6", "#c8f26a", "#ffb347", "#a385ff", "#ff6f91", "#bdbab4"];

/** One card: a passage he kept (`text`, empty for a note at a place) and his own words (`note`). */
export type Note = {
  id: number;
  uuid: string;
  bookId: number;
  kind: string;
  tags: string[];
  text: string;
  note: string;
  chapter: string | null;
  /** the printed page or page ("23"), null when the book has none */
  page: string | null;
  fraction: number | null;
  cfi: string | null;
  createdAt: number;
  updatedAt: number;
  /** when Review shows it next (ms); null = due now */
  reviewAt: number | null;
  /** out of Review ("Let it go") */
  reviewOut: boolean;
};
/** A book with cards, for the Notes page's list. */
export type NBook = { bookId: number; title: string; author: string | null; count: number; fraction: number | null; page: number | null; pages: number | null; lastAt: number };
/** The page around a passage. `mark` = [start, end] of the passage in `para`; `hidden` = the text after it is past his place. */
export type Peek = { before: string; para: string; mark: [number, number] | null; after: string | null; hidden: boolean; chapter: string | null; page: string | null };

// ---------- the answers, whatever shape they come in ----------

type Raw = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);

/** Tags as a list: "#Work  life" or ["work", "#life"] → ["work", "life"] (lowercase, no #, no repeats). */
export function tagsOf(v: unknown): string[] {
  const parts = Array.isArray(v) ? v.map(str) : str(v).split(/[\s,]+/);
  const out: string[] = [];
  for (const p of parts) {
    const t = p.trim().replace(/^#+/, "").toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, "");
    if (t && !out.includes(t)) out.push(t);
  }
  return out;
}
/** What he typed in a tags box: the same, from text. */
export const parseTags = (s: string) => tagsOf(s);

export function normNote(r: Raw): Note {
  const page = r.page ?? r.pageLabel;
  return {
    id: num(r.id) ?? 0,
    uuid: str(r.uuid),
    bookId: num(r.bookId) ?? 0,
    kind: str(r.kind) || (str(r.note).trim() ? "idea" : "hl"),
    tags: tagsOf(r.tags),
    text: str(r.text),
    note: str(r.note),
    chapter: str(r.chapter).trim() || null,
    page: page == null || page === "" ? null : str(page),
    fraction: num(r.fraction),
    cfi: str(r.cfi) || null,
    createdAt: num(r.createdAt) ?? 0,
    updatedAt: num(r.updatedAt) ?? num(r.createdAt) ?? 0,
    reviewAt: num(r.reviewAt),
    reviewOut: r.reviewOut === true || r.reviewOut === 1 || r.reviewOut === "1",
  };
}
const listOf = (v: unknown, ...keys: string[]): Raw[] => {
  if (Array.isArray(v)) return v as Raw[];
  if (v && typeof v === "object") for (const k of keys) if (Array.isArray((v as Raw)[k])) return (v as Raw)[k] as Raw[];
  return [];
};
export const normNotes = (v: unknown) => listOf(v, "notes", "rows", "cards").map(normNote);

export function normBook(r: Raw): NBook {
  return {
    bookId: num(r.bookId) ?? num(r.id) ?? 0,
    title: str(r.title) || "Untitled",
    author: str(r.author) || null,
    count: num(r.count) ?? num(r.cards) ?? num(r.notes) ?? 0,
    fraction: num(r.fraction),
    page: num(r.page),
    pages: num(r.pages),
    lastAt: num(r.lastAt) ?? num(r.latest) ?? 0,
  };
}
export const normBooks = (v: unknown) => listOf(v, "books", "rows").map(normBook);

/** The kinds setting (JSON text or a list): checked, and Highlight always there. */
export function normKinds(v: unknown): Kind[] {
  let x: unknown = v;
  if (typeof v === "string") {
    try {
      x = JSON.parse(v);
    } catch {
      x = null;
    }
  }
  const list = listOf(x, "kinds")
    .map((k) => ({ id: str(k.id).trim(), name: str(k.name).trim(), color: str(k.color).trim() }))
    .filter((k) => k.id && k.name && /^#[0-9a-f]{3,8}$/i.test(k.color));
  const seen = new Set<string>();
  const out = list.filter((k) => !seen.has(k.id) && seen.add(k.id));
  if (!out.length) return DEFAULT_KINDS.map((k) => ({ ...k }));
  if (!out.some((k) => k.id === "hl")) out.push({ ...DEFAULT_KINDS[5] });
  return out;
}

export function normPeek(r: Raw | null): Peek | null {
  if (!r || typeof r !== "object") return null;
  const para = str(r.para);
  const m = Array.isArray(r.mark) ? r.mark.map((x) => num(x)) : null;
  const mark: [number, number] | null = m && m[0] != null && m[1] != null ? [Math.max(0, Math.min(para.length, m[0])), Math.max(0, Math.min(para.length, m[1]))] : null;
  return {
    before: str(r.before),
    para,
    mark: mark && mark[1] > mark[0] ? mark : null,
    after: r.after == null ? null : str(r.after),
    hidden: r.hidden === true,
    chapter: str(r.chapter) || null,
    page: r.page == null ? null : str(r.page),
  };
}

// ---------- the calls ----------

/** The Rust side keeps tags as one string; a command may want it as text rather than a list: sent as a list,
 *  then as "a b c" when that's refused. */
async function withTags<T>(cmd: string, args: Raw & { tags?: string[] }): Promise<T> {
  try {
    return await invoke<T>(cmd, args);
  } catch (e) {
    if (args.tags && /invalid type|expected a string|sequence/i.test(String(e))) return invoke<T>(cmd, { ...args, tags: args.tags.join(" ") });
    throw e;
  }
}

export const notes = {
  list: async (f: { bookId?: number | null; kind?: string | null; tag?: string | null; q?: string | null } = {}) =>
    normNotes(await invoke("notes_list", { bookId: f.bookId ?? null, kind: f.kind ?? null, tag: f.tag ?? null, q: f.q ?? null })),
  books: async () => normBooks(await invoke("notes_books")),
  kinds: async () => normKinds(await invoke("notes_kinds")),
  setKinds: (kinds: Kind[]) => invoke<unknown>("notes_kinds_set", { kinds, value: JSON.stringify(kinds) }),
  update: (id: number, p: { kind?: string; tags?: string[]; note?: string }) => withTags<unknown>("note_update", { id, ...p }),
  /** a note with no passage, at a place in the book (the reader's "A note here") */
  add: async (p: { bookId: number; cfi: string | null; fraction: number | null; chapter: string | null; pageLabel: string | null; note: string; kind: string; tags: string[] }) =>
    normNote((await withTags<Raw>("note_add", { ...p, page: p.pageLabel })) ?? {}),
  reviewQueue: async (n = 3) => normNotes(await invoke("review_queue", { n })),
  reviewMark: (id: number, keep: boolean) => invoke<unknown>("review_mark", { id, keep }),
  peek: async (id: number) => normPeek(await invoke<Raw | null>("peek", { id })),
  export: (p: { scope: ExportScope; format: "md" | "csv"; bookId?: number | null; path: string }) =>
    invoke<unknown>("notes_export", { scope: p.scope, format: p.format, bookId: p.bookId ?? null, path: p.path }),
};
export type ExportScope = "book" | "all" | "kind";

// ---------- what the page does with them ----------

export const kindOf = (kinds: Kind[], id: string): Kind => kinds.find((k) => k.id === id) ?? { id, name: id ? id[0].toUpperCase() + id.slice(1) : "Highlight", color: "#b79cff" };

/** Cards of a kind ("all": every one) whose words, book, chapter, kind or #tags hold every word of the search. */
export function filterNotes(list: Note[], o: { kind: string; q: string; kinds: Kind[]; titles?: Map<number, string> }): Note[] {
  const words = o.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter((n) => {
    if (o.kind !== "all" && n.kind !== o.kind) return false;
    if (!words.length) return true;
    const hay = [n.text, n.note, o.titles?.get(n.bookId) ?? "", n.chapter ?? "", kindOf(o.kinds, n.kind).name].join(" ").toLowerCase();
    return words.every((w) => (w.startsWith("#") ? w.length > 1 && n.tags.some((t) => t.startsWith(w.slice(1))) : hay.includes(w) || n.tags.some((t) => t.includes(w))));
  });
}

const pageNum = (p: string | null) => {
  const m = p ? /\d+/.exec(p) : null;
  return m ? Number(m[0]) : null;
};
/** Reading order: how far through, else the page, else when it was kept. */
export function byReading(a: Note, b: Note): number {
  if (a.fraction != null && b.fraction != null && a.fraction !== b.fraction) return a.fraction - b.fraction;
  const pa = pageNum(a.page), pb = pageNum(b.page);
  if (pa != null && pb != null && pa !== pb) return pa - pb;
  return a.createdAt - b.createdAt;
}
export const byNewest = (a: Note, b: Note) => b.createdAt - a.createdAt;

/** One book's cards in reading order, a group for each run of the same chapter. */
export function chapterGroups(list: Note[]): { chapter: string; notes: Note[] }[] {
  const out: { chapter: string; notes: Note[] }[] = [];
  for (const n of list.slice().sort(byReading)) {
    const ch = n.chapter?.trim() || "";
    const last = out[out.length - 1];
    if (last && last.chapter === ch) last.notes.push(n);
    else out.push({ chapter: ch, notes: [n] });
  }
  return out;
}
/** A chapter's header: "ch. III" says "Chapter III"; none says "No chapter". */
export const chapterName = (ch: string) => (!ch ? "No chapter" : /^ch\.\s/i.test(ch) ? `Chapter ${ch.slice(4).trim()}` : ch);

/** A short place for a card's foot: "ch. III · p. 23", "Prologue 4 · p. 14", "12%". A long chapter title is left out. */
export function placeShort(n: { chapter: string | null; page: string | null; fraction: number | null }): string {
  const ch = n.chapter?.trim() ?? "";
  const m = /^(?:chapter|ch\.?)\s+([0-9]+|[ivxlcdm]+)\b/i.exec(ch);
  const c = m ? `ch. ${/^\d+$/.test(m[1]) ? m[1] : m[1].toUpperCase()}` : ch && ch.length <= 16 ? ch : "";
  const p = n.page ? `p. ${n.page}` : n.fraction != null ? `${Math.round(n.fraction * 100)}%` : "";
  return [c, p].filter(Boolean).join(" · ");
}

/** How many cards of each kind, in the kinds' order (kinds with none left out). */
export function kindCounts(list: Note[], kinds: Kind[]): [Kind, number][] {
  const c = new Map<string, number>();
  for (const n of list) c.set(n.kind, (c.get(n.kind) ?? 0) + 1);
  const out: [Kind, number][] = kinds.filter((k) => c.get(k.id)).map((k) => [k, c.get(k.id)!]);
  // a kind that was removed elsewhere but still has cards
  for (const [id, n] of c) if (!kinds.some((k) => k.id === id)) out.push([kindOf(kinds, id), n]);
  return out;
}

/** Removing a kind: its cards become plain highlights. Highlight itself stays. */
export function removeKind(kinds: Kind[], list: Note[], id: string): { kinds: Kind[]; moved: number[] } {
  if (id === "hl") return { kinds, moved: [] };
  return { kinds: kinds.filter((k) => k.id !== id), moved: list.filter((n) => n.kind === id).map((n) => n.id) };
}
/** A new kind's id from its name, never one in use. */
export function newKindId(name: string, kinds: Kind[]): string {
  const base = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "").slice(0, 12) || "kind";
  let id = base, i = 2;
  while (kinds.some((k) => k.id === id)) id = `${base}${i++}`;
  return id;
}

/** The peek's paragraph in three: before the passage, the passage, after it. */
export function peekSplit(p: Peek, text: string): [string, string, string] {
  if (p.mark) return [p.para.slice(0, p.mark[0]), p.para.slice(p.mark[0], p.mark[1]), p.para.slice(p.mark[1])];
  const i = text ? p.para.indexOf(text) : -1;
  if (i >= 0) return [p.para.slice(0, i), text, p.para.slice(i + text.length)];
  return ["", p.para, ""];
}

/** The Notes page's line under its title. */
export function notesMeta(list: Note[], books: number) {
  return { cards: list.length, books, passages: list.filter((n) => n.text.trim()).length, own: list.filter((n) => n.note.trim()).length };
}

/** The export menu: what each item makes (board EXPORTS.notes). */
export const NOTE_EXPORTS: { id: "book" | "all" | "kind" | "csv"; label: (book: string) => string; sub: string; saves: (book: string, n: number) => string }[] = [
  { id: "book", label: (b) => `${b} · Markdown`, sub: "One file in reading order, ready for Obsidian", saves: (b, n) => `Saves “${b}.md” (its ${n} ${n === 1 ? "card" : "cards"} in reading order, each with its chapter and page) where you pick` },
  { id: "all", label: () => "Every book · Markdown", sub: "One file per book", saves: () => "Saves one Markdown file per book to a folder you pick" },
  { id: "kind", label: () => "By kind · Markdown", sub: "Ideas, questions… one file each", saves: () => "Saves one Markdown file per kind (Ideas, Questions…) to a folder you pick" },
  { id: "csv", label: () => "Spreadsheet · CSV", sub: "One row per card", saves: () => "Saves every card (book, chapter, page, kind, tags, passage, note, date) as a CSV where you pick" },
];

/** A file name from a book title (Windows refuses \ / : * ? " < > |). */
export const fileName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "Notes";

/** Text for a short tooltip/title: one line, cut at `n` characters. */
export const oneLine = (s: string, n = 140) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
