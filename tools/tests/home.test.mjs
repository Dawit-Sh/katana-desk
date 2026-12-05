// npm test: Home's arithmetic (src/lib/home.ts): the board's number words, the periods, the squares, the year grid,
// the read-off line, "Your days with it", the sittings line, the library's parts, and a brand-new library (every
// card has to cope with nothing read yet).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as H from "../../src/lib/home.ts";

const day = (s) => s;
const at = (d, hh, mm = 0) => { const [y, m, dd] = d.split("-").map(Number); return new Date(y, m - 1, dd, hh, mm).getTime(); };

/** A dashboard answer for Saturday 5 December 2026 (board sample figures). */
function sample() {
  const today = "2026-12-05";
  const h = H.emptyHome(today);
  h.at = at(today, 18, 30);
  h.goal = { minutes: 30, todaySeconds: 25 * 60 };
  h.streak = { days: 9, best: 14 };
  h.week = {
    seconds: 402 * 60, pcSeconds: 257 * 60, deviceSeconds: 145 * 60, lastWeekSeconds: 340 * 60, pages: 1284, sittings: 23, avgSittingSeconds: 17 * 60,
    days: [["2026-11-30", 3600, 1800], ["2026-12-01", 4800, 0], ["2026-12-02", 1200, 4200], ["2026-12-03", 1500, 4800], ["2026-12-04", 1500, 2700], ["2026-12-05", 1080, 420], ["2026-12-06", 0, 0]],
  };
  h.todayDetail = { seconds: 1500, pages: 40, firstAt: at(today, 7, 49), sittings: [[at(today, 7, 49), at(today, 7, 58), "pc", 40], [at(today, 12, 40), at(today, 12, 47), "device", 25777], [at(today, 17, 20), at(today, 17, 29), "pc", 22]] };
  h.year = { year: 2026, days: [["2026-01-03", 1200], ["2026-11-02", 3000], ["2026-11-29", 4000], ...h.week.days.filter(([d]) => d <= today).map(([d, a, b]) => [d, a + b])] };
  h.months = [6, 9, 7, 11, 8, 10, 12, 9, 13, 10, 14, 4.2].map((x) => x * 3600);
  h.hours = Array.from({ length: 24 }, (_, i) => (i === 21 || i === 22 ? 5000 : i === 8 ? 2000 : 300));
  h.weekdays = [100, 200, 900, 300, 200, 400, 100];
  h.finished = { year: 41, month: 7, week: 2 };
  h.library = { books: 25428, bytes: 66.93e9, authors: 8032, gone: 1316, formats: [["CBZ", 206, 48.23e9], ["CBR", 35, 11.47e9], ["EPUB", 24873, 6.35e9], ["PDF", 306, 0.69e9], ["DJVU", 7, 0.19e9], ["MOBI", 1, 0.001e9]] };
  // the last 30 days (6 Nov to 5 Dec): this week as above, the days before 20 minutes on the PC and 10 on the phone,
  // 100 pages and 2 sittings; last week Monday to Saturday 600 pages in all
  const wk = new Map(h.week.days.map(([d, a, b]) => [d, [a, b]]));
  h.recentDays = h.recentDays.map(([d]) => {
    const w = wk.get(d);
    if (w) return [d, w[0], w[1], 200, 3];
    if (d === "2026-11-29") return [d, 0, 0, 0, 0];
    return [d, 1200, 600, 100, 2];
  });
  h.periods = {
    month: { seconds: 1750 * 60, pages: 5630, finished: 7, change: 11.2, topBooks: [{ bookId: 25777, title: "Clover v01", seconds: 380 * 60 }] },
    year: { seconds: 6792 * 60, pages: 24900, finished: 41, change: 42.3, topBooks: [{ bookId: 40, title: "The Prince", seconds: 660 * 60 }] },
  };
  return h;
}

test("numbers read as the board writes them", () => {
  assert.equal(H.fmtHM(0), "0 m");
  assert.equal(H.fmtHM(25), "25 m");
  assert.equal(H.fmtHM(64), "1 h 04 m");
  assert.equal(H.fmtHM(120), "2 h");
  assert.equal(H.fmtHM(59.6), "1 h");
  assert.equal(H.fmtHM(6000), "100 h");
  assert.equal(H.fmtHM(-5), "0 m");
  assert.equal(H.hm(402 * 60), "6 h 42 m");
  assert.equal(H.fmtInt(25428), "25,428");
  assert.equal(H.fmtBytes(66.93e9), "66.9 GB");
  assert.equal(H.fmtBytes(0.9e9), "0.9 GB");
  assert.equal(H.fmtBytes(68.7e6), "69 MB");
  assert.equal(H.fmtBytes(500), "1 KB");
  assert.equal(H.pctLabel(0.721), "72%");
  assert.equal(H.pctLabel(0.003), "<1%");
  assert.equal(H.fmtName("cbz"), "CBZ");
  assert.equal(H.fmtName("djvu"), "DjVu");
  assert.equal(H.greeting(7), "Good morning");
  assert.equal(H.greeting(14), "Good afternoon");
  assert.equal(H.greeting(23), "Good evening");
  assert.equal(H.greeting(2), "Good evening");
  assert.equal(H.dayLabel("2026-12-05"), "Sat 5 Dec");
});

test("ago: minutes, hours, yesterday, a weekday, then a date", () => {
  const now = at("2026-12-05", 18, 0);
  assert.equal(H.agoShort(null, now), "");
  assert.equal(H.agoShort(now - 20_000, now), "just now");
  assert.equal(H.agoShort(now - 12 * 60_000, now), "12 min ago");
  assert.equal(H.agoShort(now - 2 * 3_600_000, now), "2 h ago");
  assert.equal(H.agoShort(at("2026-12-04", 20), now), "yesterday");
  assert.equal(H.agoShort(at("2026-12-01", 9), now), "Tue");
  assert.equal(H.agoShort(at("2026-11-26", 9), now), "26 Nov");
  assert.equal(H.agoShort(at("2025-11-26", 9), now), "26 Nov 2025");
});

test("the three periods: time, the change, pages or days read, finished", () => {
  const h = sample();
  const w = H.periodView(h, "week");
  assert.equal(w.seconds, 402 * 60);
  assert.deepEqual(w.change, { text: "+18% vs last week", up: true });
  assert.equal(w.pages, 1284);
  assert.equal(w.daysSoFar, 6);
  assert.equal(w.daysRead, 6);
  assert.equal(w.finished, 2);
  assert.equal(w.spark.length, 6);
  // pages against last week's Monday to Saturday (6 days of 100), each day's pages as the spark
  assert.deepEqual(w.pagesChange, { text: "+114% vs last week", up: true });
  assert.deepEqual(w.pagesSpark, [200, 200, 200, 200, 200, 200]);
  assert.equal(w.top, h.topWeek);
  assert.equal(w.split.name, "this week");
  const m = H.periodView(h, "month");
  assert.equal(m.name, "last 30 days");
  assert.equal(m.seconds, 1750 * 60);
  assert.equal(m.pages, 5630);
  assert.equal(m.pagesChange, null);
  assert.equal(m.daysSoFar, 30);
  assert.equal(m.daysRead, 29);
  assert.equal(m.finished, 7);
  assert.deepEqual(m.change, { text: "+11% vs the 30 before", up: true });
  assert.equal(m.top[0].title, "Clover v01");
  assert.equal(m.spark.length, 10);
  // PC and phone over the 30 days
  const wpc = h.week.days.reduce((s, x) => s + x[1], 0), wdev = h.week.days.reduce((s, x) => s + x[2], 0);
  assert.deepEqual(m.split, { name: "last 30 days", pc: 23 * 1200 + wpc, dev: 23 * 600 + wdev, sittings: 23 * 2 + 6 * 3, pages: 23 * 100 + 6 * 200 });
  assert.deepEqual(H.change(600, 0, "last month"), { text: "none last month", up: true });
  const y = H.periodView(h, "year");
  assert.deepEqual(y.change, { text: "+42% vs 2025", up: true });
  assert.equal(y.pages, 24900);
  assert.equal(y.pagesSpark, null);
  assert.equal(y.finished, 41);
  assert.equal(y.spark.length, 12);
  assert.equal(y.hi, 11);
  assert.equal(y.daysSoFar, 339);
  assert.deepEqual(H.changeOf(-25.7, "the 30 before"), { text: "−26% vs the 30 before", up: false });
  assert.equal(H.changeOf(null, "2025"), null);
  // a fall shows its minus sign
  assert.deepEqual(H.change(50, 100, "last week"), { text: "−50% vs last week", up: false });
  assert.equal(H.change(0, 0, "last week"), null);
  assert.equal(H.change(10, null, "last month"), null);
});

test("reading time as squares: two weeks, the month, the year", () => {
  const h = sample();
  const w = H.dotColumns(h, "week");
  assert.equal(w.cols.length, 14);
  // last week faint, PC and phone apart from the 30 days
  assert.ok(w.cols.slice(0, 7).every((c) => c.dim && c.split));
  assert.equal(w.cols[0].pc, 1200);
  assert.ok(w.cols.slice(7).every((c) => c.split));
  assert.equal(w.cols[13].future, true);
  assert.equal(w.cols[12].day, "2026-12-05");
  assert.equal(w.unit, 10);
  assert.deepEqual(w.top, ["2 h", "1 h", "0"]);
  // a little reading still shows one square; a column never passes twelve
  assert.deepEqual(H.squares({ split: true, pc: 120, dev: 0, total: 120 }, 10), { pc: 1, dev: 0, all: 0 });
  assert.deepEqual(H.squares({ split: true, pc: 7200, dev: 7200, total: 14400 }, 10), { pc: 12, dev: 0, all: 0 });
  const m = H.dotColumns(h, "month");
  assert.equal(m.cols.length, 30);
  assert.equal(m.cols[0].day, "2026-11-06");
  assert.equal(m.cols[29].day, "2026-12-05");
  assert.ok(m.cols.every((c) => c.split && !c.future));
  const y = H.dotColumns(h, "year");
  assert.equal(y.cols.length, 12);
  assert.equal(y.unit, 120);
  assert.equal(y.cols[11].full, "December so far");
  assert.equal(H.squareUnit(300, 10), 30);
});

test("the year grid ends this week, Monday on top, nothing before 1 January", () => {
  const h = sample();
  const g = H.yearGrid(h, 20);
  assert.equal(g.weeks, 20);
  const last = g.cols[g.cols.length - 1];
  assert.equal(last[0].day, "2026-11-30");
  assert.equal(last[5].day, "2026-12-05");
  assert.equal(last[6].future, true);
  assert.ok(g.months.some((m) => m.name === "Dec"));
  // the whole year: the first column starts on the Monday before 1 January, with the days before it blank
  const all = H.yearGrid(h, 99);
  assert.equal(all.weeks, 49);
  assert.equal(all.cols[0][0].day, "2025-12-29");
  assert.equal(all.cols[0][0].secs, -1);
  assert.equal(all.cols[0][4].day, "2026-01-02");
  assert.equal(all.cols[0][4].secs, 0);
  assert.equal(all.cols[0][5].secs, 1200);
});

test("the read-off line: busiest two hours, busiest day, nights and mornings", () => {
  const h = sample();
  const r = H.readOff(h.hours, h.weekdays);
  assert.equal(r.busiest, "9 pm–11 pm");
  assert.equal(r.day, "Wednesday");
  assert.ok(r.night > 40 && r.night < 100, String(r.night));
  assert.ok(r.morning > 0 && r.morning < 50, String(r.morning));
  assert.equal(H.readOff(Array(24).fill(0), Array(7).fill(0)), null);
  // across midnight
  const late = Array(24).fill(0); late[23] = 10; late[0] = 10;
  assert.equal(H.readOff(late, [1, 0, 0, 0, 0, 0, 0]).busiest, "11 pm–1 am");
});

test("when you read: two weeks of two-hour slots, 6 am to 6 am", () => {
  const h = sample();
  // the API's 14 days ending today (Saturday 5 Dec); the grid runs last week's Monday (23 Nov) to Sunday 6 Dec
  h.twoWeekHours = Array.from({ length: 14 }, (_, i) => [H.addDays("2026-11-22", i), Array(24).fill(0)]);
  const hr = (d, x, v) => (h.twoWeekHours.find(([k]) => k === d)[1][x] += v);
  hr("2026-11-23", 9, 600); // Monday 9 am: the 8 am slot
  hr("2026-12-02", 21, 1800); hr("2026-12-02", 22, 1200); // Wednesday 8 pm and 10 pm
  hr("2026-12-03", 0, 900); // past midnight: Wednesday night's 12 am slot
  hr("2026-12-03", 3, 300); // 3 am: Wednesday night's last slot
  hr("2026-11-23", 1, 999); // last Monday before 6 am: Sunday 22 Nov's night, not on the grid
  hr("2026-11-22", 20, 999); // Sunday 22 Nov itself: before the grid
  const g = H.twoWeekGrid(h);
  assert.equal(g.days.length, 14);
  assert.equal(g.days[0].day, "2026-11-23");
  assert.equal(g.days[12].future, false);
  assert.equal(g.days[13].future, true);
  assert.equal(g.days[0].slots[1], 600);
  const we = g.days[9];
  assert.equal(we.day, "2026-12-02");
  assert.deepEqual([we.slots[7], we.slots[8], we.slots[9], we.slots[10]], [1800, 1200, 900, 300]);
  assert.equal(g.days[10].slots[9], 0);
  assert.equal(g.total, 600 + 1800 + 1200 + 900 + 300);
  const ro = H.gridReadOff(g);
  assert.equal(ro.busiest, "8 pm–10 pm");
  assert.equal(ro.day, "Wed 2");
  assert.equal(ro.night, Math.round(((1800 + 1200 + 900 + 300) / 4800) * 100));
  assert.equal(ro.morning, Math.round((600 / 4800) * 100));
  assert.equal(H.slotName(10), "2 am–6 am");
  assert.equal(H.slotName(0), "6 am–8 am");
  assert.equal(H.gridReadOff(H.twoWeekGrid(H.emptyHome("2026-12-05"))), null);
  // the board's colour: 20% plus 2% a minute, full at 40 minutes
  assert.equal(H.heatMix(0), 0);
  assert.equal(H.heatMix(60), 22);
  assert.equal(H.heatMix(40 * 60), 100);
  assert.equal(H.heatMix(90 * 60), 100);
});

test("Your days with it: days read, the average sitting, how far it moved", () => {
  const bd = [
    ["2026-11-22", 0, 0, 0, null], ["2026-11-23", 0, 0, 0, null], ["2026-11-24", 0, 0, 0, 0.0],
    ["2026-11-25", 1500, 0, 1, 0.02], ["2026-11-26", 0, 0, 0, null], ["2026-11-27", 1080, 720, 2, 0.03],
    ["2026-11-28", 0, 0, 0, null], ["2026-11-29", 0, 3000, 1, 0.05], ["2026-11-30", 0, 3300, 1, 0.07],
    ["2026-12-01", 0, 0, 0, null], ["2026-12-02", 0, 0, 0, null], ["2026-12-03", 0, 0, 0, null],
    ["2026-12-04", 0, 2700, 1, 0.08], ["2026-12-05", 0, 420, 1, 0.09],
  ];
  const v = H.bookDaysView(bd);
  assert.equal(v.daysRead, 6);
  assert.equal(Math.round(v.avgSitting), Math.round((1500 + 1800 + 3000 + 3300 + 2700 + 420) / 7));
  assert.equal(v.last, 0.09);
  assert.ok(Math.abs(v.gain - 0.09) < 1e-9);
  assert.equal(v.firstDay, "2026-11-25");
  // a day not read carries the day before's place, so the line never drops to zero
  assert.equal(v.cols[8].frac, 0.07);
  assert.equal(v.cols[9].frac, 0.07);
  assert.equal(v.maxFrac, 0.1);
  assert.equal(v.maxSecs, 3600);
  // where it stood when the two weeks began: started inside them (0), or 4% in on the first day
  assert.ok(Math.abs(H.bookDaysView(bd, 0, 0.09).gain - 0.09) < 1e-9);
  assert.ok(Math.abs(H.bookDaysView(bd, 0.04, 0.1).gain - 0.06) < 1e-9);
  assert.ok(Math.abs(H.bookDaysView(bd, 0.04, null).gain - 0.05) < 1e-9);
  // nothing known: no line, no gain
  const none = H.bookDaysView([]);
  assert.equal(none.daysRead, 0);
  assert.equal(none.gain, null);
  assert.equal(none.last, null);
});

test("a sitting's place on its day's line, 6 am to 6 am", () => {
  const d = "2026-12-05";
  assert.deepEqual(H.sitBar(at(d, 6), at(d, 12)), { left: 0, width: 25 });
  const s = H.sitBar(at(d, 7, 49), at(d, 7, 58));
  assert.ok(Math.abs(s.left - (109 / 1440) * 100) < 1e-9);
  assert.ok(s.width >= 0.9);
  // after midnight it sits at the right, on the day it started
  const late = H.sitBar(at("2026-12-06", 0, 20), at("2026-12-06", 1, 0));
  assert.ok(late.left > 70 && late.left < 80, String(late.left));
  assert.equal(H.SIT_AXIS.length, 7);
});

test("the streak's ticks and the library's parts", () => {
  assert.deepEqual(H.streakTicks(9, 14), { n: 14, on: 9 });
  assert.deepEqual(H.streakTicks(0, 0), { n: 7, on: 0 });
  assert.deepEqual(H.streakTicks(40, 60), { n: 20, on: 13 });
  const h = sample();
  const p = H.libraryParts(h.library.formats);
  assert.deepEqual(p.map((x) => x.name), ["CBZ", "CBR", "EPUB", "Other"]);
  assert.ok(Math.abs(p.reduce((s, x) => s + x.share, 0) - 1) < 1e-9);
  assert.equal(p[0].tip, "206 CBZ comics");
  assert.equal(p[2].tip, "24,873 EPUB books");
  assert.equal(p[3].tip, "314 others: PDF 306, DjVu 7, MOBI 1");
  assert.equal(Math.round(p[0].share * 1000) / 10, 72.1);
  // four kinds or fewer: no Other
  assert.deepEqual(H.libraryParts([["EPUB", 3, 3e6], ["PDF", 1, 1e6]]).map((x) => x.name), ["EPUB", "PDF"]);
  assert.deepEqual(H.libraryParts([]), []);
  assert.deepEqual(H.bestMonth(h.months, 11), { i: 10, isNow: false });
  assert.equal(H.bestMonth(Array(12).fill(0), 3), null);
});

test("a brand-new library: every figure copes with nothing at all", () => {
  const h = H.emptyHome("2026-01-01");
  assert.equal(H.anyReading(h), false);
  assert.equal(H.hasPhone(h), false);
  assert.equal(H.phoneName(h), null);
  for (const per of ["week", "month", "year"]) {
    const q = H.periodView(h, per);
    assert.equal(q.seconds, 0);
    assert.ok(q.daysSoFar >= 1);
    const d = H.dotColumns(h, per);
    assert.ok(d.cols.length > 0);
    assert.ok(d.cols.every((c) => H.squares(c, d.unit).pc + H.squares(c, d.unit).dev + H.squares(c, d.unit).all === 0));
  }
  // 1 January: one week, the days before it blank
  const g = H.yearGrid(h, 30);
  assert.equal(g.weeks, 1);
  assert.equal(g.cols[0][3].day, "2026-01-01");
  assert.equal(g.cols[0][2].secs, -1);
  assert.equal(H.readOff(h.hours, h.weekdays), null);
  assert.equal(H.bookDaysView(h.bookDays).daysRead, 0);
  assert.deepEqual(H.libraryParts(h.library.formats), []);
  assert.equal(H.periodView(h, "week").change, null);
  // a phone heard of: its name comes from the books it read
  const s = sample();
  s.reading = [{ bookId: 1, title: "Clover v01", author: null, format: "cbz", fraction: 0.09, openedAt: 1, lastDevice: "Galaxy A15", secsLeft: null }];
  assert.equal(H.phoneName(s), "Galaxy A15");
  assert.equal(H.hasPhone(s), true);
  assert.equal(H.deviceName("pc"), "this PC");
  assert.equal(H.isLayout("stats"), true);
  assert.equal(H.isLayout("grid"), false);
  assert.equal(H.isColour("ember"), true);
  assert.equal(H.isColour("pink"), false);
  void day;
});

test("round 2, the goal card: the last seven days, met days, the goal streak past seven days, the average", () => {
  const today = "2026-12-05";
  const h = H.emptyHome(today);
  h.goal = { minutes: 30, todaySeconds: 25 * 60 };
  // 10 days back all over 30 min, then today 25
  h.year.days = Array.from({ length: 10 }, (_, i) => [H.addDays(today, -10 + i), 40 * 60]);
  h.week.seconds = 3600; h.week.pages = 120;
  const g = H.goalWeek(h, 30);
  assert.equal(g.days.length, 7);
  assert.equal(g.days[6][0], today);
  assert.equal(g.days[6][1], 25, "today from the goal's own seconds");
  assert.equal(g.met, 6);
  assert.equal(g.streak, 10, "today not met yet keeps the days before");
  assert.equal(g.left, 5);
  assert.equal(g.avg, Math.round((6 * 40 + 25) / 7));
  assert.equal(g.pace, 2);
  // goalDays wins over the year's days
  h.goalDays = [[H.addDays(today, -1), 0]];
  assert.equal(H.goalWeek(h, 30).streak, 0);
  h.goal.todaySeconds = 31 * 60;
  assert.equal(H.goalWeek(h, 30).streak, 1);
  assert.equal(H.goalWeek(h, 30).left, 0);
});

test("round 3, PC and phone each day: the week's days, else the last 30; tooltips", () => {
  const today = "2026-12-05";
  const h = H.emptyHome(today);
  h.week.days[0] = [h.week.days[0][0], 1800, 600];
  const w = H.mixBars(h, "week");
  assert.equal(w.bars.length, 7);
  assert.equal(w.bars[0].label, "Mon");
  assert.equal(H.mixTip(w.bars[0]), `${H.dayLabel(h.week.days[0][0])} · 75% PC, 25% phone`);
  assert.equal(w.bars[6].future, true);
  assert.match(H.mixTip(w.bars[6]), /not yet$/);
  assert.match(H.mixTip(w.bars[1]), /nothing read$/);
  const m = H.mixBars(h, "month");
  assert.equal(m.bars.length, 30);
  assert.equal(m.bars[29].label, "5 Dec");
  assert.equal(H.mixBars(h, "year").bars.length, 30);
});

test("round 2, the pie's Books: biggest first, Unsorted the faintest, counts in the list", () => {
  const p = H.kindParts([["Fiction", 13827, 1], ["Unsorted", 440, 1], ["Comics", 247, 1], ["Non-fiction", 10920, 1]]);
  assert.deepEqual(p.map((x) => [x.name, x.fill]), [["Fiction", 0], ["Non-fiction", 1], ["Unsorted", 3], ["Comics", 2]]);
  assert.equal(p[0].detail, "13,827");
  assert.equal(p[3].tip, "247 comics and manga");
  assert.equal(H.kindParts(undefined).length, 0);
  assert.equal(H.kindParts([["Fiction", 0, 0]]).length, 0);
});

test("round 3, a chapter on Home: numbers only, a chapter's own title never", () => {
  assert.equal(H.chapterTag("ch. VII"), "ch. VII");
  assert.equal(H.chapterTag("Chapter 12"), "ch. 12");
  assert.equal(H.chapterTag("CHAPTER iii"), "ch. III");
  assert.equal(H.chapterTag("Prologue 4"), "Prologue 4");
  assert.equal(H.chapterTag("XIV."), "ch. XIV");
  assert.equal(H.chapterTag("The Death of Lucy"), null);
  assert.equal(H.chapterTag("Chapter 3: The Death of Lucy"), null);
  assert.equal(H.chapterTag(null), null);
});

test("the goal card's pages to go: the book's own pace, else the week's, never past the book's end", async () => {
  const H = await import("../../src/lib/home.ts");
  // Clover: 202 pages to go in 70 minutes = 2.886 a minute; 5 minutes left = 14 pages
  assert.equal(H.goalPages({ page: 20, pages: 222, secsLeft: 70 * 60 }, 5, 1), 14);
  // an EPUB (no pages): the week's pace
  assert.equal(H.goalPages({ page: null, pages: null, secsLeft: 3000 }, 10, 1.25), 13);
  // never more than what's left of the book
  assert.equal(H.goalPages({ page: 220, pages: 222, secsLeft: 600 }, 30, 1), 2);
  // goal met, no book, no pace
  assert.equal(H.goalPages({ page: 20, pages: 222, secsLeft: 4200 }, 0, 1), null);
  assert.equal(H.goalPages(null, 5, 1), null);
  assert.equal(H.goalPages({ page: null, pages: null, secsLeft: null }, 5, null), null);
});
