// npm test: the title bar's sun/moon switch (src/lib/tone.ts): to the other tone's last theme, Paper / Graphite first.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as T from "../../src/lib/tone.ts";

test("the switch goes to the other tone's last theme, or Paper / Graphite", () => {
  assert.equal(T.flipTheme("graphite", null), "paper");
  assert.equal(T.flipTheme("paper", null), "graphite");
  assert.equal(T.flipTheme("oled", "sepia"), "sepia");
  assert.equal(T.flipTheme("sepia", "blueprint"), "blueprint");
  // a remembered theme of the same tone, or not a theme, doesn't count
  assert.equal(T.flipTheme("oled", "contrast"), "paper");
  assert.equal(T.flipTheme("paper", "detective"), "graphite");
  assert.equal(T.flipTheme("paper", "nope"), "graphite");
});

test("the theme showing when it follows Windows", () => {
  assert.equal(T.shownTheme("system", true), "graphite");
  assert.equal(T.shownTheme("system", false), "paper");
  assert.equal(T.shownTheme("sepia", true), "sepia");
});
