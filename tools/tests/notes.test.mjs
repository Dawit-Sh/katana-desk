// npm test: Notes' arithmetic (src/lib/notes.ts): the answers in whatever shape they come, tags, the search (words
// and #tags), reading order and chapters, the card's short place, kinds (counts, remove, a new id) and the peek split.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as N from "../../src/lib/notes.ts";

const K = N.DEFAULT_KINDS;
const note = (o) => N.normNote({ id: 1, uuid: "u", bookId: 40, kind: "hl", tags: "", text: "", note: "", chapter: null, page: null, fraction: null, createdAt: 0, ...o });

test("tags: #, case, commas, repeats and odd characters go", () => {
  assert.deepEqual(N.tagsOf("#Work  life, #work"), ["work", "life"]);
  assert.deepEqual(N.tagsOf(["#Change", "change", "big-idea", "a.b"]), ["change", "big-idea", "ab"]);
  assert.deepEqual(N.tagsOf(null), []);
  assert.deepEqual(N.tagsOf("   "), []);
  assert.deepEqual(N.parseTags("#décisions ##x"), ["décisions", "x"]);
});

test("a note from the Rust side: string tags, pageLabel, numbers as text, a note with no kind", () => {
  const n = N.normNote({ id: "7", uuid: "a", bookId: 40, tags: "success  work", pageLabel: 41, reviewOut: 1, note: "Why?", text: "x", createdAt: 5 });
  assert.equal(n.id, 7);
  assert.deepEqual(n.tags, ["success", "work"]);
  assert.equal(n.page, "41");
  assert.equal(n.reviewOut, true);
  assert.equal(n.kind, "idea", "a card with his words and no kind is an idea (the migration's rule)");
  assert.equal(N.normNote({ text: "only a passage" }).kind, "hl");
  assert.equal(n.updatedAt, 5);
  assert.deepEqual(N.normNotes({ notes: [{ id: 1 }, { id: 2 }] }).map((x) => x.id), [1, 2]);
  assert.deepEqual(N.normNotes([{ id: 3 }]).map((x) => x.id), [3]);
  assert.deepEqual(N.normNotes(null), []);
});

test("books: ids, counts under any name", () => {
  const b = N.normBooks([{ id: 40, title: "The Prince", cards: 7, fraction: 0.28 }, { bookId: 44, title: "", notes: 2 }]);
  assert.deepEqual(b.map((x) => [x.bookId, x.title, x.count]), [[40, "The Prince", 7], [44, "Untitled", 2]]);
});

test("kinds: JSON text or a list, bad ones out, Highlight always there, defaults when empty", () => {
  assert.deepEqual(N.normKinds(null).map((k) => k.id), ["idea", "insp", "interp", "q", "fact", "hl"]);
  assert.deepEqual(N.normKinds("not json").length, 6);
  const k = N.normKinds(JSON.stringify([{ id: "idea", name: "Idea", color: "#ff8a6b" }, { id: "x", name: "", color: "#fff" }, { id: "idea", name: "Again", color: "#000" }, { id: "w", name: "Work", color: "red" }]));
  assert.deepEqual(k.map((x) => x.id), ["idea", "hl"]);
  assert.deepEqual(N.normKinds({ kinds: [{ id: "hl", name: "Passage", color: "#b79cff" }] }).map((x) => x.name), ["Passage"]);
});

test("search: every word must match; #tag matches tags; kind filter", () => {
  const list = [
    note({ id: 1, kind: "idea", text: "a blunder ought never to be perpetrated", note: "Putting off a hard call", tags: ["decisions"], chapter: "ch. III" }),
    note({ id: 2, kind: "fact", text: "sanjaks", note: "Ottoman provinces", tags: ["history"] }),
    note({ id: 3, kind: "q", text: "first storm", note: "What counts as foundations", tags: ["success"] }),
  ];
  const titles = new Map([[40, "The Prince"]]);
  const f = (kind, q) => N.filterNotes(list, { kind, q, kinds: K, titles }).map((n) => n.id);
  assert.deepEqual(f("all", ""), [1, 2, 3]);
  assert.deepEqual(f("all", "#dec"), [1]);
  assert.deepEqual(f("all", "#"), [], "a lone # matches nothing");
  assert.deepEqual(f("all", "hard call"), [1]);
  assert.deepEqual(f("all", "prince ottoman"), [2]);
  assert.deepEqual(f("all", "question"), [3], "the kind's name");
  assert.deepEqual(f("all", "history"), [2], "a tag without the #");
  assert.deepEqual(f("fact", "storm"), []);
  assert.deepEqual(f("q", ""), [3]);
});

test("reading order and chapters: fraction, then page, then when; runs of a chapter", () => {
  const list = [
    note({ id: 1, chapter: "ch. VII", fraction: 0.07, createdAt: 3 }),
    note({ id: 2, chapter: "ch. III", fraction: 0.03, createdAt: 9 }),
    note({ id: 3, chapter: "ch. VII", fraction: 0.07, createdAt: 1 }),
    note({ id: 4, chapter: null, fraction: null, page: "12", createdAt: 2 }),
    note({ id: 5, chapter: null, fraction: null, page: "9", createdAt: 4 }),
  ];
  const g = N.chapterGroups(list.slice(0, 3));
  assert.deepEqual(g.map((x) => [x.chapter, x.notes.map((n) => n.id)]), [["ch. III", [2]], ["ch. VII", [3, 1]]]);
  assert.deepEqual(list.slice(3).sort(N.byReading).map((n) => n.id), [5, 4]);
  assert.equal(N.chapterName("ch. VII"), "Chapter VII");
  assert.equal(N.chapterName(""), "No chapter");
  assert.equal(N.chapterName("Prologue 4"), "Prologue 4");
});

test("a card's short place: chapter numbers kept, long titles left out", () => {
  assert.equal(N.placeShort({ chapter: "ch. III", page: "23", fraction: 0.03 }), "ch. III · p. 23");
  assert.equal(N.placeShort({ chapter: "CHAPTER vii. Concerning New Principalities", page: null, fraction: 0.07 }), "ch. VII · 7%");
  assert.equal(N.placeShort({ chapter: "Prologue 4", page: "14", fraction: null }), "Prologue 4 · p. 14");
  assert.equal(N.placeShort({ chapter: "The Night the Count Came for Lucy", page: null, fraction: 0.5 }), "50%");
  assert.equal(N.placeShort({ chapter: null, page: null, fraction: null }), "");
});

test("kinds: counts in the kinds' order, a removed kind's cards become highlights, new ids never clash", () => {
  const list = [note({ id: 1, kind: "q" }), note({ id: 2, kind: "idea" }), note({ id: 3, kind: "q" }), note({ id: 4, kind: "gone" })];
  assert.deepEqual(N.kindCounts(list, K).map(([k, n]) => [k.id, n]), [["idea", 1], ["q", 2], ["gone", 1]]);
  const r = N.removeKind(K, list, "q");
  assert.deepEqual(r.moved, [1, 3]);
  assert.ok(!r.kinds.some((k) => k.id === "q"));
  assert.deepEqual(N.removeKind(K, list, "hl").moved, [], "Highlight can't go");
  assert.equal(N.newKindId("Idea", K), "idea2");
  assert.equal(N.newKindId("Work notes!", K), "worknotes");
  assert.equal(N.newKindId("???", K), "kind");
  assert.equal(N.kindOf(K, "zzz").name, "Zzz");
});

test("the peek: the mark first, else the passage found in the paragraph, else all of it", () => {
  const p = N.normPeek({ before: "b", para: "one two three", mark: [4, 7], after: null, hidden: true });
  assert.deepEqual(N.peekSplit(p, "two"), ["one ", "two", " three"]);
  assert.equal(p.hidden, true);
  assert.equal(p.after, null);
  const q = N.normPeek({ para: "one two three", mark: [9, 3] });
  assert.equal(q.mark, null, "a mark that runs backwards is no mark");
  assert.deepEqual(N.peekSplit(q, "three"), ["one two ", "three", ""]);
  assert.deepEqual(N.peekSplit(q, "nope"), ["", "one two three", ""]);
  assert.deepEqual(N.normPeek({ para: "abc", mark: [1, 99] }).mark, [1, 3]);
  assert.equal(N.normPeek(null), null);
});

test("the page's line, file names, one-line titles", () => {
  const list = [note({ text: "a", note: "" }), note({ text: "", note: "mine" }), note({ text: "b", note: "c" })];
  assert.deepEqual(N.notesMeta(list, 2), { cards: 3, books: 2, passages: 2, own: 2 });
  assert.equal(N.fileName('Moby Dick; or: The "Whale"?'), "Moby Dick; or The Whale");
  assert.equal(N.oneLine("a\n b", 10), "a b");
  assert.equal(N.oneLine("x".repeat(20), 10).length, 10);
});
