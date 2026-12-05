// npm test: the round 3 Home memory fix. The pie is cut once per set of shares (Home used to cut it again, 5-14 ms and
// ~8 MB of short-lived arrays, on every visit), and the sidebar counts the books on this PC without copying the list.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pebblePie } from "../../src/lib/pebble.ts";
import { byIdOf, localCount } from "../../src/lib/format.ts";

test("the same shares give the same pie without cutting it again; other shares or the other mode cut a new one", () => {
  const a = pebblePie([13827, 10920, 440, 247], "books");
  const t = performance.now();
  const b = pebblePie([13827, 10920, 440, 247], "books");
  assert.ok(performance.now() - t < 2, "second ask is a lookup");
  assert.equal(a, b);
  assert.notEqual(pebblePie([13827, 10920, 440, 247], "space"), a);
  assert.notEqual(pebblePie([13827, 10920, 441, 247], "books"), a);
  // a few dozen different libraries later the cache is still small and still right
  for (let i = 0; i < 40; i++) pebblePie([50 + i, 30, 15, 5], "space");
  assert.deepEqual(pebblePie([13827, 10920, 440, 247], "books").drawn, a.drawn);
});

test("localCount counts the books on this PC", () => {
  assert.equal(localCount([]), 0);
  assert.equal(localCount([{ source: "local" }, { source: "grimmory" }, { source: "local" }]), 2);
});

test("byIdOf makes one map per list and finds every id", () => {
  const list = [{ id: 3, t: "a" }, { id: 9, t: "b" }];
  const m = byIdOf(list);
  assert.equal(byIdOf(list), m, "the same list gives the same map");
  assert.equal(m.get(9).t, "b");
  assert.notEqual(byIdOf([...list]), m, "a new list gets its own map");
});
