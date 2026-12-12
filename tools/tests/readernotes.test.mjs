// npm test: the reader's side of Notes (round 3): a note with no passage is never drawn on the page, and what he types
// in the highlight card's #tag box becomes the Notes page's tags (src/reader/marks.ts, src/lib/notes.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { isOwnNote } from "../../src/reader/marks.ts";
import { tagsOf } from "../../src/lib/notes.ts";

test("a note with no passage (note_add: text '') is his own note; any words make it a highlight", () => {
  assert.equal(isOwnNote({ text: "" }), true);
  assert.equal(isOwnNote({ text: "   \n " }), true);
  assert.equal(isOwnNote({ text: "I had seen little of Holmes lately." }), false);
});

test("the #tag box: Fate, #memory, a comma or a space at the end, repeats and odd characters", () => {
  // what TagField hands to tagsOf as he types, then filters against the card's tags
  assert.deepEqual(tagsOf("Fate"), ["fate"]);
  assert.deepEqual(tagsOf("#memory,"), ["memory"]);
  assert.deepEqual(tagsOf("plan "), ["plan"]);
  assert.deepEqual(tagsOf("##Big-Idea!"), ["big-idea"]);
  const have = ["fate"];
  assert.deepEqual(tagsOf("fate love").filter((t) => !have.includes(t)), ["love"]);
});
