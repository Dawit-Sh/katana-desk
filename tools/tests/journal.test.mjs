// npm test: the Journal's arithmetic (src/lib/journal.ts): the answer in either shape, a book read on two devices,
// the four-week calendar (Monday first, today in the last row, the rest of the week "not yet"), dot sizes, the
// streak, how far back to load for a day, and the books table's sort.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as J from "../../src/lib/journal.ts";

const at = (d, hh, mm = 0) => { const [y, m, dd] = d.split("-").map(Number); return new Date(y, m - 1, dd, hh, mm).getTime(); };

test("a day: sittings as lists or objects, sorted; a book on PC and phone is one row with both", () => {
  const d = J.normDay({
    day: "2026-12-05", pcSeconds: 900, deviceSeconds: 420, pages: 40,
    sittings: [[at("2026-12-05", 12, 40), at("2026-12-05", 12, 47), "device", 25777], { start: at("2026-12-05", 7, 49), end: at("2026-12-05", 7, 58), device: "pc", bookId: 40 }],
    books: [{ bookId: 40, seconds: 540, pages: 8, device: "pc" }, { bookId: 25777, seconds: 420, pages: 17, device: "device" }, { bookId: 40, seconds: 60, pages: 1, device: "device" }],
    notes: [9, { id: 5 }],
    words: [{ word: "fortune", meaning: "luck", bookId: 40 }, { word: "" }],
  });
  assert.equal(d.seconds, 1320, "seconds from PC + phone when not sent");
  assert.deepEqual(d.sittings.map((s) => [s[2], s[3]]), [["pc", 40], ["device", 25777]]);
  assert.deepEqual(d.books.map((b) => [b.bookId, b.seconds, b.devices]), [[40, 600, ["pc", "device"]], [25777, 420, ["device"]]]);
  assert.deepEqual(d.notes, [9, 5]);
  assert.deepEqual(d.words.map((w) => w.word), ["fortune"]);
});

test("the answer: {days} or a list, bad days out, oldest first", () => {
  const a = J.normDays({ days: [{ day: "2026-12-05" }, { day: "2026-12-04" }, { day: "nope" }] });
  assert.deepEqual(a.map((d) => d.day), ["2026-12-04", "2026-12-05"]);
  assert.deepEqual(J.normDays([{ day: "2026-12-01" }]).map((d) => d.day), ["2026-12-01"]);
  assert.deepEqual(J.normDays(null), []);
});

test("the calendar: four weeks from a Monday, today in the last row, later days not yet", () => {
  const today = "2026-12-05"; // a Saturday
  const days = [{ day: "2026-12-05", seconds: 1500 }, { day: "2026-11-09", seconds: 600 }, { day: "2026-11-26", seconds: 0 }].map((x) => J.normDay(x));
  const c = J.calendar(today, days);
  assert.equal(c.length, 28);
  assert.equal(c[0].day, "2026-11-09", "a Monday, three weeks before this one");
  assert.equal(c[27].day, "2026-12-06");
  assert.equal(c[26].today, true);
  assert.equal(c[27].future, true);
  assert.equal(c[0].secs, 600);
  assert.equal(J.spanLabel(c), "9 Nov – 6 Dec");
  const m = J.journalMeta(days, today, c);
  assert.equal(m.past, 27);
  assert.equal(m.read, 2);
  assert.equal(m.inAll, 2100);
});

test("dots: 6 px at the least, 24 for the most read day, nothing for none", () => {
  assert.equal(J.dotSize(0, 3600), 0);
  assert.equal(J.dotSize(3600, 3600), 24);
  assert.equal(J.dotSize(1, 3600), 6);
  assert.equal(J.dotSize(900, 3600), 15);
  assert.equal(J.dotSize(9999, 3600), 24, "never past the biggest");
});

test("streak: up to today, or yesterday when today isn't read yet", () => {
  const D = (list) => list.map(([day, seconds]) => J.normDay({ day, seconds }));
  assert.equal(J.streakIn(D([["2026-12-05", 60], ["2026-12-04", 60], ["2026-12-02", 60]]), "2026-12-05"), 2);
  assert.equal(J.streakIn(D([["2026-12-04", 60], ["2026-12-03", 60]]), "2026-12-05"), 2);
  assert.equal(J.streakIn(D([]), "2026-12-05"), 0);
});

test("how far back to load: four weeks, or enough to hold an older day", () => {
  assert.equal(J.daysToCover("2026-12-05", null), 28);
  assert.equal(J.daysToCover("2026-12-05", "2026-12-01"), 28);
  assert.equal(J.daysToCover("2026-12-05", "2026-10-01"), 66);
  assert.equal(J.daysToCover("2026-12-05", "2020-01-01"), 400);
});

test("the books table: each column sorts, the title A to Z first, a second click flips", () => {
  const rows = J.normRows({ rows: [
    { bookId: 1, title: "b", seconds: 60, fraction: 0.5, lastAt: 3 },
    { bookId: 2, title: "A", seconds: 600, fraction: null, lastAt: 9 },
    { bookId: 3, title: "c", seconds: 300, fraction: 0.1, lastAt: 1 },
  ] });
  assert.deepEqual(J.sortRows(rows, "seconds", -1).map((r) => r.bookId), [2, 3, 1]);
  assert.deepEqual(J.sortRows(rows, "title", 1).map((r) => r.bookId), [2, 1, 3]);
  assert.deepEqual(J.sortRows(rows, "fraction", -1).map((r) => r.bookId), [1, 3, 2], "no progress sorts last");
  assert.deepEqual(J.nextSort({ key: "seconds", dir: -1 }, "seconds"), { key: "seconds", dir: 1 });
  assert.deepEqual(J.nextSort({ key: "seconds", dir: -1 }, "title"), { key: "title", dir: 1 });
  assert.deepEqual(J.nextSort({ key: "title", dir: 1 }, "pages"), { key: "pages", dir: -1 });
});

test("the day's head and the device words", () => {
  assert.deepEqual(J.dayHead("2026-12-05").weekday, "Saturday");
  assert.match(J.dayHead("2026-12-05").date, /^5 December/);
  assert.equal(J.devicesLabel(["pc", "device"], "Galaxy A15"), "PC and Galaxy A15");
});

test("a day as the Desk sends it: his words kept, a count of passages, a phone's book that isn't here by its title", () => {
  const d = J.normDay({
    day: "2026-12-03",
    books: [{ bookId: null, title: "The Count of Monte Cristo", seconds: 1260, pages: 30, device: "device" }, { bookId: 40, title: "The Prince", seconds: 600, pages: 9, device: "both" }, { bookId: null, seconds: 5 }],
    notes: [2, 4],
    kept: [{ id: 2, uuid: "u2", kind: "interp", text: "Why change meets pushback", bookId: 40, chapter: "ch. VI" }, { id: 4, kind: "", text: "Easy rise", bookId: 40, chapter: null }, { kind: "q" }],
    highlights: 3,
  });
  assert.deepEqual(d.books.map((b) => [b.bookId, b.title, b.seconds, b.devices]), [[null, "The Count of Monte Cristo", 1260, ["device"]], [40, "The Prince", 600, ["pc", "device"]]]);
  assert.deepEqual(d.kept.map((k) => [k.id, k.kind, k.text, k.chapter]), [[2, "interp", "Why change meets pushback", "ch. VI"], [4, "hl", "Easy rise", null]]);
  assert.equal(d.highlights, 3);
  assert.deepEqual(J.normDay({ day: "2026-12-03" }).kept, []);
});

test("the export menu: what the Desk writes (one Markdown file, a CSV, notes a file per book), no JSON", () => {
  assert.deepEqual(J.JOURNAL_EXPORTS.map((x) => [x.id, x.to]), [["md", "file"], ["csv", "file"], ["notes", "folder"]]);
});
