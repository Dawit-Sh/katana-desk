// The pebble pie on Home ("What fills D:\Books"), built the way his reference 2 is built: one round disk, cut by
// straight cuts that all start from one point off the centre (toward the small pieces), so the small pieces come
// out short and chunky and the big one fat; the smallest piece is a cap cut off the big one; one even gap between
// every piece; every corner rounded, small where the cuts meet and wide at the rim. Measured off the reference
// (its disk = 100 here): gap 7.4, rim corners 11, meeting corners 4.4, meeting point 0.45 off the centre at
// 211 deg, the cut under it at 91 deg. `pebbleGeom` and `pebbleCut` are the approved board's code, ported as they
// are (board v5, 2026-12-05); `pebblePie` adds what real data needs (checks and the plainer fallbacks).
// Pure, so `npm test` checks it.

export type Pt = [number, number];
/** A half-plane: the points p with n·p >= c. `ray` marks a cut through the meeting point. */
type Half = { n: Pt; c: number; ray?: boolean };
/** One drawn piece: its path, centroid, area, the meeting point, and the clipped polygon the path sits inside. */
export type Piece = { d: string; c: Pt; a: number; J: Pt; poly: Pt[] };
export type PebOpts = {
  jOff?: number; jA?: number; aB?: number; capA?: number; capL?: number; g?: number; ro?: number; ri?: number;
  aA?: number; aC?: number; hC?: number; cal?: number[];
};

/** The disk's radius and centre in the pie's own units (the SVG's viewBox is -6 -6 212 212). */
export const R = 100;
export const O: Pt = [100, 100];
/** The even gap between pieces. */
export const GAP = 7.4;

// the cuts are placed by area, then nudged by how the reference itself sits against that (fitted on its pixels:
// 98% overlap on the two big pieces, 96% on the 10% piece, 89% on the cap; no two pieces touch, every gap 7.4)
export const PEBCAL = [15.4, 15.81, 1.83]; // cut A +15.4 deg, cut C +15.81 deg, chord +1.83 against the area-only placing

export function pebbleGeom(vs: number[], o: PebOpts = {}): Piece[] & { ang: { aA: number; aC: number; hC: number } } {
  const PEB = { jOff: 0.36, jA: 211.75, aB: 97.8, capA: 277.35, capL: 260, g: 7.4, ro: 12, ri: 4.4, ...o };
  const s0 = pebbleCut(vs, PEB).ang, cal = o.cal ?? PEBCAL;
  return pebbleCut(vs, { ...PEB, aA: s0.aA + cal[0], aC: s0.aC + cal[1], hC: s0.hC + cal[2] });
}

export function pebbleCut(vs: number[], o: PebOpts = {}): Piece[] & { ang: { aA: number; aC: number; hC: number } } {
  const g = o.g ?? 7.4, ro = o.ro ?? 11, ri = o.ri ?? 4.4, D = Math.PI / 180, TAU = 2 * Math.PI;
  const add = (p: Pt, q: Pt): Pt => [p[0] + q[0], p[1] + q[1]], sub = (p: Pt, q: Pt): Pt => [p[0] - q[0], p[1] - q[1]], mul = (p: Pt, k: number): Pt => [p[0] * k, p[1] * k];
  const dot = (p: Pt, q: Pt) => p[0] * q[0] + p[1] * q[1], len = (p: Pt) => Math.hypot(p[0], p[1]), dir = (a: number): Pt => [Math.cos(a), Math.sin(a)], unit = (p: Pt) => mul(p, 1 / len(p));
  const area = Math.PI * R * R, aB = (o.aB ?? 91) * D, jA = (o.jA ?? 211) * D, capN = dir((o.capA ?? 270) * D);
  let jOff = o.jOff ?? 0.45, J: Pt = O, aA = 0, aC = 0;
  const rho = (a: number) => { const d = sub(J, O), u = dir(a), b = dot(d, u), c = dot(d, d) - R * R; return -b + Math.sqrt(b * b - c); };
  const wedge = (a0: number, a1: number) => { const n = Math.max(16, Math.ceil((a1 - a0) / (0.25 * D))), h = (a1 - a0) / n; let s = 0; for (let i = 0; i < n; i++) { const r = rho(a0 + (i + 0.5) * h); s += (r * r * h) / 2; } return s; };
  const solve = (a0: number, t: number) => { let lo = a0, hi = a0 + TAU; for (let k = 0; k < 46; k++) { const m = (lo + hi) / 2; if (wedge(a0, m) < t) lo = m; else hi = m; } return (lo + hi) / 2; };
  // the big piece's corner at the meeting point must stay under 170 deg: if the small pieces are very small, the point moves further out
  for (let k = 0; k < 40; k++) { J = add(O, mul(dir(jA), jOff * R)); aA = solve(aB, vs[1] * area); aC = solve(aA, vs[2] * area); if (aB + TAU - aC < 170 * D || jOff > 0.8) break; jOff += 0.015; }
  if (o.aA != null && o.aC != null) { aA = o.aA * D; aC = o.aC * D; }
  const clip = (pts: Pt[], n: Pt, c: number) => { const out: Pt[] = []; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length], dp = dot(n, p) - c, dq = dot(n, q) - c; if (dp >= 0) out.push(p); if ((dp >= 0) !== (dq >= 0)) out.push(add(p, mul(sub(q, p), dp / (dp - dq)))); } return out; };
  const shoe = (pts: Pt[]) => { let s = 0, cx = 0, cy = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length], k = p[0] * q[1] - q[0] * p[1]; s += k; cx += (p[0] + q[0]) * k; cy += (p[1] + q[1]) * k; } return { a: Math.abs(s) / 2, c: (s ? [cx / (3 * s), cy / (3 * s)] : [O[0], O[1]]) as Pt }; };
  const wpoly = (a0: number, a1: number) => { const pts: Pt[] = [J], n = Math.ceil((a1 - a0) / D); for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n; pts.push(add(J, mul(dir(a), rho(a)))); } return pts; };
  const bigW = wpoly(aC, aB + TAU); let lo = -R, hi = R;
  for (let k = 0; k < 46; k++) { const h = (lo + hi) / 2; if (shoe(clip(bigW, capN, dot(capN, O) + h)).a > vs[3] * area) lo = h; else hi = h; }
  const hC = dot(capN, O) + (o.hC != null ? o.hC : (lo + hi) / 2);
  const ray = (a: number, end: number): Half => { const u = dir(a), n: Pt = end ? [u[1], -u[0]] : [-u[1], u[0]]; return { n, c: dot(n, J) + g / 2, ray: true }; };
  // the cap's own left side: from where cut C meets the chord, steeper than cut C (the reference's is near upright)
  // the cap's side and the 10% piece share that line, so the piece is cut back by it too (one even gap, no overlap);
  // if cut C already leans further left than the side, the cap simply follows cut C
  let capSide: Half = ray(aC, 0), sideCut: Half | null = null;
  if (o.capL != null && (((aC - o.capL * D) % TAU) + TAU) % TAU < Math.PI) { const uc = dir(aC), t = (hC - dot(capN, J)) / dot(capN, uc), Pm = add(J, mul(uc, t)), u = dir(o.capL * D), n: Pt = [-u[1], u[0]];
    capSide = { n, c: dot(n, Pm) + g / 2 }; sideCut = { n: mul(n, -1), c: -dot(n, Pm) + g / 2 }; }
  const pieces: Half[][] = [[ray(aC, 0), ray(aB, 1), { n: mul(capN, -1), c: -hC + g / 2 }], [ray(aB, 0), ray(aA, 1)], [ray(aA, 0), ray(aC, 1), ...(sideCut ? [sideCut] : [])], [capSide, ray(aB, 1), { n: capN, c: hC + g / 2 }]];
  const lineX = (a: Half, b: Half): Pt | null => { const det = a.n[0] * b.n[1] - a.n[1] * b.n[0]; return Math.abs(det) < 1e-9 ? null : [(a.c * b.n[1] - b.c * a.n[1]) / det, (a.n[0] * b.c - b.n[0] * a.c) / det]; };
  const ang = (p: Pt) => Math.atan2(p[1] - O[1], p[0] - O[0]), f = (v: number) => v.toFixed(2), P = (q: Pt) => `${f(q[0])} ${f(q[1])}`;
  const disk: Pt[] = []; for (let i = 0; i < 720; i++) disk.push(add(O, mul(dir((i * TAU) / 720), R)));
  type V = { p: Pt; e: (number | "C")[] };
  const res = pieces.map((hs): Piece => {
    const ok = (p: Pt, skip: number[]) => hs.every((h, i) => skip.includes(i) || dot(h.n, p) >= h.c - 1e-6) && len(sub(p, O)) <= R + 1e-6, V: V[] = [];
    for (let i = 0; i < hs.length; i++) for (let j = i + 1; j < hs.length; j++) { const p = lineX(hs[i], hs[j]); if (p && ok(p, [i, j])) V.push({ p, e: [i, j] }); }
    hs.forEach((h, i) => { const dd = h.c - dot(h.n, O); if (Math.abs(dd) >= R) return; const Q = add(O, mul(h.n, dd)), w: Pt = [-h.n[1], h.n[0]], s = Math.sqrt(R * R - dd * dd);
      [add(Q, mul(w, s)), sub(Q, mul(w, s))].forEach((p) => { if (ok(p, [i])) V.push({ p, e: [i, "C"] }); }); });
    let poly = disk; hs.forEach((h) => { poly = clip(poly, h.n, h.c); }); const sh = shoe(poly);
    if (V.length < 2) return { d: "", c: sh.c, a: sh.a, J, poly };
    const m = mul(V.reduce((s, v) => add(s, v.p), [0, 0] as Pt), 1 / V.length), n = V.length;
    V.sort((u, v) => Math.atan2(u.p[1] - m[1], u.p[0] - m[0]) - Math.atan2(v.p[1] - m[1], v.p[0] - m[0]));
    const E = V.map((v, k) => { const w = V[(k + 1) % n], both = v.e.filter((x) => w.e.includes(x)); if (both.length < 2) return both[0];
      const mid = add(O, mul(dir(ang(v.p) + ((ang(w.p) - ang(v.p) + TAU) % TAU) / 2), R)); return hs.every((h) => dot(h.n, mid) >= h.c - 1e-6) ? "C" : both.find((x) => x !== "C"); });
    const elen = (k: number) => { const a = V[k].p, b = V[(k + 1) % n].p; return E[k] === "C" ? R * ((ang(b) - ang(a) + TAU) % TAU) : len(sub(b, a)); };
    const lc = (h: Half, v: Pt, r0: number, L: number) => { let r = r0; for (let it = 0; it < 40; it++) { const dd = h.c + r - dot(h.n, O), s2 = (R - r) ** 2 - dd * dd; if (s2 >= 0) {
        const Q = add(O, mul(h.n, dd)), w: Pt = [-h.n[1], h.n[0]], s = Math.sqrt(s2), F1 = add(Q, mul(w, s)), F2 = sub(Q, mul(w, s)), F = len(sub(F1, v)) < len(sub(F2, v)) ? F1 : F2;
        const Tl = sub(F, mul(h.n, r)), Tc = add(O, mul(sub(F, O), R / (R - r))); if ((len(sub(Tl, v)) <= L * 0.5 && len(sub(Tc, v)) <= L * 0.5) || r < 0.4) return { r, Tl, Tc }; } r *= 0.88; }
      return { r: 0, Tl: v, Tc: v }; };
    const Cn = V.map((v, k) => { const kp = (k - 1 + n) % n, ei = E[kp], eo = E[k], Li = elen(kp), Lo = elen(k);
      if (ei !== "C" && eo !== "C") { const r0 = hs[ei as number].ray && hs[eo as number].ray ? ri : ro, ui = unit(sub(v.p, V[kp].p)), uo = unit(sub(V[(k + 1) % n].p, v.p)), th = Math.acos(Math.max(-1, Math.min(1, -dot(ui, uo))));
        let r = r0, t = r / Math.tan(th / 2); const tm = Math.min(Li, Lo) * 0.5; if (t > tm) { t = tm; r = t * Math.tan(th / 2); } return { r, ti: sub(v.p, mul(ui, t)), to: add(v.p, mul(uo, t)) }; }
      if (eo === "C") { const x = lc(hs[ei as number], v.p, ro, Math.min(Li, Lo)); return { r: x.r, ti: x.Tl, to: x.Tc }; }
      const x = lc(hs[eo as number], v.p, ro, Math.min(Li, Lo)); return { r: x.r, ti: x.Tc, to: x.Tl }; });
    let d = `M${P(Cn[0].to)}`;
    for (let k = 0; k < n; k++) { const nk = (k + 1) % n, A = Cn[k].to, B = Cn[nk].ti;
      d += E[k] === "C" ? ` A${R} ${R} 0 ${((ang(B) - ang(A) + TAU) % TAU) > Math.PI ? 1 : 0} 1 ${P(B)}` : ` L${P(B)}`;
      d += ` A${f(Cn[nk].r)} ${f(Cn[nk].r)} 0 0 1 ${P(Cn[nk].to)}`; }
    return { d: d + "Z", c: sh.c, a: sh.a, J, poly };
  });
  return Object.assign(res, { ang: { aA: aA / D, aC: aC / D, hC: hC - dot(capN, O) } });
}

// ---------- what real data needs ----------

/**
 * The shares as drawn: share^0.8, the smallest at least 11.5% before the gaps, so the big piece doesn't swallow
 * the rest and a 1% piece can be seen (the reference's own drawn proportions). The labels keep the real numbers.
 */
export function easeShares(shares: number[], power = 0.8): number[] {
  const e0 = shares.map((x) => Math.pow(Math.max(0, x), power)), s0 = e0.reduce((a, b) => a + b, 0) || 1;
  const e1 = e0.map((v) => Math.max(0.115, v / s0)), s1 = e1.reduce((a, b) => a + b, 0);
  return e1.map((v) => v / s1);
}

/** How far a drawn piece may fall below a smaller one before the drawing counts as out of order (share of the disk). */
export const ORDER_TOLERANCE = 0.012;

/** How far a piece's drawn share may stray from its eased share (the reference's own nudges stay well inside). */
export const SHARE_RANGE: [number, number] = [0.6, 1.6];

/**
 * Every piece drawn, none too small to see, the drawn areas in the shares' order (big to small), the disk filled
 * (only the gaps missing), and no piece far from its share (a cut that can't hold a share clips it short).
 */
export function piecesOk(pieces: Piece[], targets: number[]): boolean {
  const disk = Math.PI * R * R;
  if (pieces.length !== targets.length) return false;
  const sum = pieces.reduce((s, p) => s + (p.a || 0), 0);
  if (!(sum > disk * 0.84)) return false;
  for (let i = 0; i < pieces.length; i++) {
    if (!pieces[i].d || !(pieces[i].a > disk * 0.02)) return false;
    const share = pieces[i].a / sum;
    if (share < targets[i] * SHARE_RANGE[0] || share > targets[i] * SHARE_RANGE[1]) return false;
    for (let j = i + 1; j < pieces.length; j++) {
      if (targets[i] >= targets[j] && pieces[i].a < pieces[j].a - ORDER_TOLERANCE * disk) return false;
    }
  }
  return true;
}

const f2 = (v: number) => v.toFixed(2);
const P2 = (q: Pt) => `${f2(q[0])} ${f2(q[1])}`;

/** Plain wedges from the centre, the same even gap, rounded corners; the first starts at the top, clockwise. */
export function wedges(vs: number[], g = GAP, ro = 11, ri = 4.4): Piece[] {
  const TAU = 2 * Math.PI, D = Math.PI / 180;
  const at = (a: number, r = R): Pt => [O[0] + r * Math.cos(a), O[1] + r * Math.sin(a)];
  if (vs.length <= 1) {
    const poly: Pt[] = [];
    for (let i = 0; i < 720; i++) poly.push(at((i * TAU) / 720));
    return [{ d: `M${O[0] + R} ${O[1]} A${R} ${R} 0 1 1 ${O[0] - R} ${O[1]} A${R} ${R} 0 1 1 ${O[0] + R} ${O[1]}Z`, c: O, a: Math.PI * R * R, J: O, poly }];
  }
  const out: Piece[] = [];
  let a0 = -Math.PI / 2;
  for (const v of vs) {
    const span = v * TAU, a1 = a0 + span;
    // the two sides, each moved g/2 into the piece
    const n0: Pt = [-Math.sin(a0), Math.cos(a0)], n1: Pt = [Math.sin(a1), -Math.cos(a1)];
    const c0 = n0[0] * O[0] + n0[1] * O[1] + g / 2, c1 = n1[0] * O[0] + n1[1] * O[1] + g / 2;
    const det = n0[0] * n1[1] - n0[1] * n1[0];
    // where the moved sides meet (behind the centre for a piece over half the disk); side by side when they're parallel
    const X: Pt = Math.abs(det) > 1e-6 ? [(c0 * n1[1] - c1 * n0[1]) / det, (n0[0] * c1 - n1[0] * c0) / det] : [O[0] + (n0[0] + n1[0]) * g / 4, O[1] + (n0[1] + n1[1]) * g / 4];
    // where each moved side meets the rim: the angle shifts by asin((g/2)/R)
    const da = Math.asin(g / 2 / R), s = a0 + da, e = a1 - da;
    const S = at(s), E = at(e);
    const poly: Pt[] = [];
    const steps = Math.max(2, Math.ceil((e - s) / D));
    for (let i = 0; i <= steps; i++) poly.push(at(s + ((e - s) * i) / steps));
    poly.push(X);
    // area and centroid
    let A2 = 0, cx = 0, cy = 0;
    for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length], k = p[0] * q[1] - q[0] * p[1]; A2 += k; cx += (p[0] + q[0]) * k; cy += (p[1] + q[1]) * k; }
    const c: Pt = A2 ? [cx / (3 * A2), cy / (3 * A2)] : O;
    // a label point that stays inside a big piece: on its middle line, halfway out
    const mid = (s + e) / 2, lab: Pt = span > Math.PI ? at(mid, R * 0.55) : c;
    // rounded corners: wide at the rim, small where the sides meet
    const toward = (p: Pt, q: Pt, t: number): Pt => { const dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy) || 1; return [p[0] + (dx / L) * t, p[1] + (dy / L) * t]; };
    const sideLen = Math.hypot(S[0] - X[0], S[1] - X[1]);
    const tr = Math.min(ro, sideLen * 0.4, ((e - s) * R) * 0.3), tx = Math.min(ri, sideLen * 0.3);
    const sArc = at(s + tr / R), eArc = at(e - tr / R);
    const sLine = toward(S, X, tr), eLine = toward(E, X, tr), xs = toward(X, S, tx), xe = toward(X, E, tx);
    const large = e - s - (2 * tr) / R > Math.PI ? 1 : 0;
    const d = `M${P2(sArc)} A${R} ${R} 0 ${large} 1 ${P2(eArc)} Q${P2(E)} ${P2(eLine)} L${P2(xe)} Q${P2(X)} ${P2(xs)} L${P2(sLine)} Q${P2(S)} ${P2(sArc)}Z`;
    out.push({ d, c: lab, a: Math.abs(A2) / 2, J: O, poly });
    a0 = a1;
  }
  return out;
}

export type PieKind = "pebble" | "pebble-plain" | "wedges";

/**
 * The pie for real shares (big to small, any scale): four kinds = the pebble, checked; if a piece comes out empty
 * or the areas leave the shares' order, the pebble again without the reference's nudges and the cap's own side;
 * if still not, plain rounded wedges from the centre with the same gap. One to three kinds = rounded wedges.
 */
export function pebblePie(shares: number[], mode: "space" | "books" = "space"): PebblePie {
  // round 3 memory fix: the cut costs 5-14 ms and ~8 MB of short-lived arrays, and Home asked for it again on every
  // visit; the same shares give the same pie, so the last few are kept (read-only: the chart only draws them)
  const key = `${mode}|${shares.join(",")}`;
  const hit = PIES.get(key);
  if (hit) return hit;
  const pie = cutPie(shares, mode);
  if (PIES.size >= 8) PIES.delete(PIES.keys().next().value as string);
  PIES.set(key, pie);
  return pie;
}
export type PebblePie = { pieces: Piece[]; kind: PieKind; drawn: number[] };
const PIES = new Map<string, PebblePie>();

function cutPie(shares: number[], mode: "space" | "books"): PebblePie {
  const total = shares.reduce((a, b) => a + Math.max(0, b), 0);
  const real = total > 0 ? shares.map((s) => Math.max(0, s) / total) : shares.map(() => 1 / Math.max(1, shares.length));
  const drawn = mode === "books" ? easeShares(real, 1) : easeShares(real);
  if (drawn.length === 4 && mode === "books") {
    // round 2, Books (board pebble(), pieMode "books"): the biggest piece is just over half, so the meeting point
    // sits nearer the middle (jOff .25) and the cap follows the cut; the shares unbent (power 1)
    try {
      const a = pebbleGeom(drawn, { jOff: 0.25, capL: undefined, cal: [0, 0, 0] });
      if (piecesOk(a, drawn)) return { pieces: a, kind: "pebble", drawn };
    } catch {
      /* the wedges below */
    }
  } else if (drawn.length === 4) {
    try {
      const a = pebbleGeom(drawn);
      if (piecesOk(a, drawn)) return { pieces: a, kind: "pebble", drawn };
      const b = pebbleGeom(drawn, { cal: [0, 0, 0], capL: undefined });
      if (piecesOk(b, drawn)) return { pieces: b, kind: "pebble-plain", drawn };
    } catch {
      /* falls through to the wedges */
    }
  }
  return { pieces: wedges(drawn), kind: "wedges", drawn };
}

// ---------- distances, for the checks ----------

const segDist = (p: Pt, a: Pt, b: Pt) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};
const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const segsCross = (a: Pt, b: Pt, c: Pt, d: Pt) => cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;
export function inside(p: Pt, poly: Pt[]): boolean {
  let s = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) s = !s;
  }
  return s;
}

/** The smallest distance between two polygons' outlines (0 when they cross or one holds the other). */
export function polyDistance(a: Pt[], b: Pt[]): number {
  if (!a.length || !b.length) return Infinity;
  if (inside(a[0], b) || inside(b[0], a)) return 0;
  let m = Infinity;
  for (let i = 0; i < a.length; i++) {
    const a0 = a[i], a1 = a[(i + 1) % a.length];
    for (let j = 0; j < b.length; j++) {
      const b0 = b[j], b1 = b[(j + 1) % b.length];
      if (segsCross(a0, a1, b0, b1)) return 0;
      m = Math.min(m, segDist(a0, b0, b1), segDist(a1, b0, b1), segDist(b0, a0, a1), segDist(b1, a0, a1));
    }
  }
  return m;
}
