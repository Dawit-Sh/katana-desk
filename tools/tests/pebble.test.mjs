// npm test: Home's pebble pie (src/lib/pebble.ts): every piece drawn, the drawn areas in the shares' order, one even
// gap between every two pieces (never closer than the gap less 0.05, measured between the clipped pieces), and the
// fallbacks when the reference's cut can't hold the shares.
import { test } from "node:test";
import assert from "node:assert/strict";
import { GAP, ORDER_TOLERANCE, R, SHARE_RANGE, easeShares, pebbleCut, pebbleGeom, pebblePie, piecesOk, polyDistance, wedges } from "../../src/lib/pebble.ts";

const DISK = Math.PI * R * R;

/** Checks one share set: pieces drawn, in order, gaps kept. Returns the kind used. */
function check(shares, label = JSON.stringify(shares)) {
  const { pieces, kind, drawn } = pebblePie(shares);
  assert.equal(pieces.length, shares.length, `${label}: one piece per share`);
  const sum = pieces.reduce((s, p) => s + p.a, 0);
  assert.ok(sum > DISK * 0.84, `${label} (${kind}): only the gaps may be missing (${(sum / DISK).toFixed(2)} of the disk drawn)`);
  pieces.forEach((p, i) => {
    assert.ok(p.d.length > 0, `${label}: a piece has no path`);
    assert.ok(p.a > DISK * 0.02, `${label}: a piece is too small (${p.a.toFixed(0)})`);
    assert.ok(Number.isFinite(p.c[0]) && Number.isFinite(p.c[1]), `${label}: label point`);
    const share = p.a / sum;
    assert.ok(share >= drawn[i] * SHARE_RANGE[0] && share <= drawn[i] * SHARE_RANGE[1], `${label} (${kind}): piece ${i} drawn at ${share.toFixed(3)} for ${drawn[i].toFixed(3)}`);
  });
  for (let i = 0; i < pieces.length; i++)
    for (let j = i + 1; j < pieces.length; j++) {
      if (drawn[i] >= drawn[j]) assert.ok(pieces[i].a >= pieces[j].a - ORDER_TOLERANCE * DISK, `${label}: piece ${i} drawn smaller than ${j}`);
      const d = polyDistance(pieces[i].poly, pieces[j].poly);
      assert.ok(d >= GAP - 0.05, `${label} (${kind}): pieces ${i} and ${j} are ${d.toFixed(3)} apart`);
    }
  return kind;
}

test("the board's own share set draws the pebble, as approved", () => {
  const shares = [72.1, 17.1, 9.5, 1.3];
  assert.equal(check(shares), "pebble");
  // the eased shares land near the reference's drawn proportions (60/18/13/9)
  const e = easeShares(shares.map((s) => s / 100));
  assert.deepEqual(e.map((v) => Math.round(v * 100)), [59, 19, 12, 11]);
  // the exact board call gives the same pieces
  const board = pebbleGeom(e);
  const pie = pebblePie(shares).pieces;
  assert.deepEqual(pie.map((p) => p.d), board.map((p) => p.d));
});

test("even shares, one huge share and the classic awkward sets all keep their gaps and order", () => {
  for (const s of [
    [25, 25, 25, 25],
    [95, 3, 1.5, 0.5],
    [40, 30, 20, 10],
    [50, 49, 0.5, 0.5],
    [99.97, 0.01, 0.01, 0.01],
    [34, 33, 32, 1],
    [60, 20, 12, 8],
  ]) check(s);
});

test("many random share sets: never a missing piece, never two pieces closer than the gap", () => {
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const kinds = { pebble: 0, "pebble-plain": 0, wedges: 0 };
  for (let k = 0; k < 160; k++) {
    const n = 1 + (k % 4);
    const raw = Array.from({ length: n }, () => Math.pow(rnd(), 1 + 3 * rnd()) * 100 + 0.001);
    const s = raw.sort((a, b) => b - a);
    kinds[check(s)]++;
  }
  // most four-kind sets keep the reference's look
  assert.ok(kinds.pebble + kinds["pebble-plain"] > 0, JSON.stringify(kinds));
});

test("one, two and three kinds are rounded wedges; one kind is the whole disk", () => {
  const one = pebblePie([5]);
  assert.equal(one.kind, "wedges");
  assert.equal(one.pieces.length, 1);
  assert.ok(Math.abs(one.pieces[0].a - DISK) < DISK * 0.01);
  assert.equal(check([80, 20]), "wedges");
  assert.equal(check([50, 50]), "wedges");
  assert.equal(check([70, 20, 10]), "wedges");
  assert.equal(check([99, 1]), "wedges");
});

test("the order check catches a drawing whose areas leave the shares' order, and the pie falls back", () => {
  const drawn = easeShares([0.4, 0.3, 0.2, 0.1]);
  // the reference's cut forced far off: piece 1 swallows piece 0's room
  const bad = pebbleCut(drawn, { jOff: 0.36, jA: 211.75, aB: 97.8, capA: 277.35, g: 7.4, ro: 12, ri: 4.4, aA: 200, aC: 210, hC: 0 });
  assert.equal(piecesOk(bad, drawn), false);
  // nothing at all, or a zero share, still gives a drawing
  assert.equal(pebblePie([0, 0, 0, 0]).pieces.length, 4);
  assert.equal(pebblePie([10, 0, 0, 0]).pieces.every((p) => p.d), true);
});

test("the wedges' meeting point sits behind the centre for a piece over half the disk", () => {
  const [big, small] = wedges([0.75, 0.25]);
  assert.ok(big.a > small.a * 2.5);
  assert.ok(polyDistance(big.poly, small.poly) >= GAP - 0.05);
});

test("round 2, Books: his library by kind (13,827 / 10,920 / 440 / 247) draws as the board's pebble, the gaps even", () => {
  const r = pebblePie([13827, 10920, 440, 247], "books");
  assert.equal(r.kind, "pebble");
  assert.ok(piecesOk(r.pieces, r.drawn));
  // unbent shares (power 1), the two small ones lifted to be seen
  assert.ok(r.drawn[0] > 0.44 && r.drawn[0] < 0.47, String(r.drawn[0]));
  for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) assert.ok(polyDistance(r.pieces[i].poly, r.pieces[j].poly) >= GAP - 0.05);
  // two kinds: wedges
  assert.equal(pebblePie([10, 3], "books").kind, "wedges");
});
