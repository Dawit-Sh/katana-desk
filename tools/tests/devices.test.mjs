// npm test: the sidebar's Devices (src/lib/devices.ts): when a phone was last in step in words, online or not,
// the pairing code's time left, and this week's figures for this PC and for the phones.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as D from "../../src/lib/devices.ts";

const now = new Date(2026, 11, 5, 21, 30).getTime(); // Sat 5 Dec 21:30
const min = 60_000;

test("ago in words: just now, minutes, hours today, yesterday, a date", () => {
  assert.equal(D.agoLabel(now - 20_000, now), "just now");
  assert.equal(D.agoLabel(now - 2 * min, now), "2 min ago");
  assert.equal(D.agoLabel(now - 3 * 60 * min, now), "3 h ago");
  assert.equal(D.agoLabel(new Date(2026, 11, 4, 20, 0).getTime(), now), "yesterday");
  assert.equal(D.agoLabel(new Date(2026, 10, 25, 9, 0).getTime(), now), "25 Nov");
  assert.equal(D.agoLabel(new Date(2025, 10, 25, 9, 0).getTime(), now), "25 Nov 2025");
  // just after midnight, 2 hours back is still "h ago", not "yesterday"
  const early = new Date(2026, 11, 5, 0, 30).getTime();
  assert.equal(D.agoLabel(early - 2 * 60 * min, early), "2 h ago");
});

test("a phone's line and dot: syncing now, seen lately, seen long ago, never", () => {
  const a15 = { deviceId: "a15", name: "Galaxy A15", pairedAt: now - 9 * 86_400_000, seenAt: now - 2 * min };
  const old = { deviceId: "tab", name: "Tab", pairedAt: now - 30 * 86_400_000, seenAt: now - 3 * 86_400_000 };
  const fresh = { deviceId: "new", name: "New", pairedAt: now - min, seenAt: null };
  const st = { syncing: [], lastSync: null };
  assert.equal(D.deviceLine(st, a15, now), "in step · 2 min ago");
  assert.equal(D.isOnline(st, a15, now), true);
  assert.equal(D.isOnline(st, old, now), false);
  assert.equal(D.deviceLine(st, fresh, now), "linked, not in step yet");
  assert.equal(D.isOnline(st, fresh, now), false);
  const syncing = { syncing: [{ deviceId: "tab", name: "Tab", since: now - 5000, at: now }], lastSync: null };
  assert.equal(D.deviceLine(syncing, old, now), "in step now");
  assert.equal(D.isOnline(syncing, old, now), true);
  // the last sync's end counts when it's later than seenAt
  const ended = { syncing: [], lastSync: { deviceId: "tab", at: now - 4 * min } };
  assert.equal(D.deviceLine(ended, old, now), "in step · 4 min ago");
  assert.equal(D.isOnline(ended, old, now), true);
});

test("the pairing code's time left", () => {
  assert.equal(D.codeLeft(now + 298_000, now), "4:58");
  assert.equal(D.codeLeft(now + 9_000, now), "0:09");
  assert.equal(D.codeLeft(now - 1, now), null);
  assert.equal(D.codeLeft(null, now), null);
});

test("this week on this PC and on the phones: seconds, sittings, books (only days of this week)", () => {
  const h = {
    week: { days: [["2026-11-30", 600, 0], ["2026-12-01", 0, 300], ["2026-12-05", 1200, 900]] },
    weekSittings: [
      ["2026-11-29", [[1, 2, "pc", 7]]], // last Sunday: not this week
      ["2026-11-30", [[1, 2, "pc", 40]]],
      ["2026-12-01", [[1, 2, "device", 25777]]],
      ["2026-12-05", [[1, 2, "pc", 40], [3, 4, "device", 9], [5, 6, "device", null]]],
    ],
  };
  assert.deepEqual(D.sideWeek(h, "pc"), { seconds: 1800, sittings: 2, books: [40] });
  assert.deepEqual(D.sideWeek(h, "device"), { seconds: 1200, sittings: 3, books: [25777, 9] });
  assert.deepEqual(D.sideWeek(null, "pc"), { seconds: 0, sittings: 0, books: [] });
  assert.equal(D.hmShort(4 * 3600 + 17 * 60), "4 h 17 m");
  assert.equal(D.hmShort(38 * 60), "38 m");
});
