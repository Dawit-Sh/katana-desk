// Home's word web (his Obsidian idea): the book in the middle, every word you looked up in it around it like a
// dandelion, clockwise from the top in reading order; each word's dot says new, learning or learned. A card on Home,
// and its own page (⤢): This book / All books, drag to move, wheel to zoom, fit, click a word for its meaning.
// Never the sentence a word came from (that's text from inside the book), and never a chapter's name: a place in
// the book is its percent (or a PDF's page number).
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { emit, listen } from "@tauri-apps/api/event";
import { words, type Word } from "../../lib/words";
import { wordState, STATE_NAME, type WordState } from "../../lib/graphview";
import { paletteOf } from "../Cover";
import { Card, Ico, LEFT, Stroke, useBook, useCoverUrl, useRow } from "./parts";
import { useHomeCtx } from "./ctx";

export type WBook = { bookId: number; title: string; author: string | null; words: Word[] };
const ST: Record<WordState, string> = { new: "s-new", learning: "s-ing", learned: "s-ed" };
const place = (w: Word) => (w.pageLabel ? `p. ${w.pageLabel}` : w.fraction != null ? `${Math.round(w.fraction * 100)}%` : "");
const short = (s: string | null, n = 90) => (!s ? "" : s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** The words grouped by book, each book's words in reading order; the book being read first, then by count. */
export function groupWords(list: Word[], first: number | null): WBook[] {
  const m = new Map<number, WBook>();
  for (const w of list) {
    if (w.bookId == null) continue;
    let b = m.get(w.bookId);
    if (!b) m.set(w.bookId, (b = { bookId: w.bookId, title: w.bookTitle ?? "A book", author: w.bookAuthor, words: [] }));
    b.words.push(w);
  }
  const books = [...m.values()];
  for (const b of books) b.words.sort((x, y) => (x.fraction ?? 2) - (y.fraction ?? 2) || x.createdAt - y.createdAt);
  return books.sort((a, b) => (a.bookId === first ? -1 : b.bookId === first ? 1 : b.words.length - a.words.length || a.title.localeCompare(b.title)));
}

/** All the words, loaded once and again when they change anywhere in the app. */
export function useWordBooks(first: number | null, tick: number) {
  const [list, setList] = useState<Word[] | null>(null);
  const load = useRef(() => {});
  load.current = () => {
    words.list(null).then(setList).catch(() => setList([]));
  };
  useEffect(() => load.current(), [tick]);
  useEffect(() => {
    const un = listen("words-changed", () => load.current());
    return () => {
      un.then((f) => f()).catch(() => {});
    };
  }, []);
  const books = useMemo(() => groupWords(list ?? [], first), [list, first]);
  return { books, loaded: list != null, reload: () => load.current() };
}

type DOpts = { cx: number; cy: number; cw: number; R: number; f: number; sel: number | null; anim: boolean; label: boolean; max?: number; onWord: (w: Word) => void; onHub: (b: WBook) => void };

function Dandelion({ b, o }: { b: WBook; o: DOpts }) {
  const id = useId().replace(/:/g, "");
  const url = useCoverUrl(b.bookId);
  const all = b.words, W = o.max && all.length > o.max ? all.filter((_, i) => i % Math.ceil(all.length / o.max!) === 0).slice(0, o.max) : all;
  const n = W.length, { cx, cy, cw, R } = o, chh = cw * 1.5;
  const rings = n > 24 ? [1, 0.8, 0.6] : n > 6 ? [1, 0.8] : [1];
  const fs = n > 24 ? 0.85 : 1;
  const edge = (a: number) => {
    const c = Math.cos(a), s = Math.sin(a), t = Math.min((cw / 2 + 5) / Math.max(0.001, Math.abs(c)), (chh / 2 + 5) / Math.max(0.001, Math.abs(s)));
    return [cx + t * c, cy + t * s];
  };
  const [c1, c2, ct] = paletteOf(b.title, b.author);
  return (
    <g className={o.anim ? "anim" : ""}>
      {W.map((w, i) => {
        const a = -Math.PI / 2 + ((i + 0.5) / n) * Math.PI * 2, r = R * rings[i % rings.length];
        const x = cx + r * Math.cos(a), y = cy + r * Math.sin(a), [x0, y0] = edge(a);
        const mx = cx + r * 0.55 * Math.cos(a + 0.16), my = cy + r * 0.55 * Math.sin(a + 0.16);
        const len = Math.hypot(x - x0, y - y0) * 1.08;
        return <path key={`s${w.id}`} className="stem" d={`M${x0.toFixed(1)} ${y0.toFixed(1)} Q${mx.toFixed(1)} ${my.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`} style={{ ["--len" as string]: len.toFixed(0), animationDelay: `${Math.min(i, 30) * 28}ms` }} />;
      })}
      <g className="hub" onClick={() => o.onHub(b)} data-tip={`${b.title} · ${all.length} ${all.length === 1 ? "word" : "words"}: the book's page`}>
        <clipPath id={`cl${id}`}>
          <rect x={cx - cw / 2} y={cy - chh / 2} width={cw} height={chh} rx={Math.max(3, cw / 12)} />
        </clipPath>
        {url ? (
          <image href={url} x={cx - cw / 2} y={cy - chh / 2} width={cw} height={chh} preserveAspectRatio="xMidYMid slice" clipPath={`url(#cl${id})`} />
        ) : (
          <>
            <defs>
              <linearGradient id={`gr${id}`} x1="0" y1="0" x2="0.4" y2="1">
                <stop offset="0" stopColor={c1} />
                <stop offset="1" stopColor={c2} />
              </linearGradient>
            </defs>
            <rect x={cx - cw / 2} y={cy - chh / 2} width={cw} height={chh} rx={Math.max(3, cw / 12)} fill={`url(#gr${id})`} />
            <text x={cx} y={cy + 4} textAnchor="middle" style={{ fill: ct, fontSize: cw * 0.34, fontWeight: 700 }}>{b.title.slice(0, 1)}</text>
          </>
        )}
        {o.label && (
          <text x={cx} y={(cy + chh / 2 + 16 * o.f).toFixed(1)} textAnchor="middle" style={{ fontSize: 12 * o.f }}>
            {short(b.title, 28)}
          </text>
        )}
      </g>
      {W.map((w, i) => {
        const a = -Math.PI / 2 + ((i + 0.5) / n) * Math.PI * 2, r = R * rings[i % rings.length];
        const x = cx + r * Math.cos(a), y = cy + r * Math.sin(a), f = o.f * fs;
        const c = Math.cos(a), anc = c > 0.25 ? "start" : c < -0.25 ? "end" : "middle";
        const lx = x + (anc === "start" ? 9 : anc === "end" ? -9 : 0) * f, ly = y + (anc === "middle" ? (Math.sin(a) > 0 ? 18 : -11) * f : 4 * f);
        const st = wordState(w);
        const tip = `${w.word}${w.meaning ? ` · ${short(w.meaning)}` : ""} · ${b.title}${place(w) ? `, at ${place(w)}` : ""} · ${STATE_NAME[st]}`;
        return (
          <g key={w.id} className={`seed ${o.sel === w.id ? "sel" : ""}`} onClick={() => o.onWord(w)} data-tip={tip} style={{ ["--dx" as string]: `${(cx - x).toFixed(0)}px`, ["--dy" as string]: `${(cy - y).toFixed(0)}px`, animationDelay: `${Math.min(i, 30) * 28}ms` }}>
            <circle className="hit" cx={x.toFixed(1)} cy={y.toFixed(1)} r={12 * f} />
            {[-0.55, 0, 0.55].map((d) => (
              <line key={d} className="pap" x1={x.toFixed(1)} y1={y.toFixed(1)} x2={(x + 6 * f * Math.cos(a + d)).toFixed(1)} y2={(y + 6 * f * Math.sin(a + d)).toFixed(1)} />
            ))}
            <circle className={`sd ${ST[st]}`} cx={x.toFixed(1)} cy={y.toFixed(1)} r={4.2 * f} />
            <text x={lx.toFixed(1)} y={ly.toFixed(1)} textAnchor={anc} style={{ fontSize: 12 * f }}>{w.word}</text>
          </g>
        );
      })}
    </g>
  );
}

const Legend = () => (
  <div className="kh-wlegend">
    <span><i style={{ background: "var(--kh-s-new)" }} />New</span>
    <span><i style={{ background: "var(--kh-s-ing)" }} />Learning</span>
    <span><i style={{ background: "var(--kh-s-ed)" }} />Learned</span>
  </div>
);
const chipName = (t: string) => short(t.replace(/^The Complete /, ""), 24);
/** The web's reach in the card: as far as the card's drawing area allows (review round 2: the web drew 290 of 420
 *  units high and left a band above the legend). The words stand ~57 units out on either side of the ring, so the
 *  width keeps 130 for them; never smaller than the layout's own R. The web reaches ~13 units further up than down,
 *  so its centre sits 8 lower. */
const fillR = (w: number, h: number, R?: number) => Math.max(R ?? Math.min(w, h) * 0.36, Math.min((h - 28) / 2, (w - 130) / 2));

export function WwCard({ books, cur, setCur, w = 420, h = 270, R, cw = 40, chips = 3 }: { books: WBook[]; cur: number | null; setCur: (id: number) => void; w?: number; h?: number; R?: number; cw?: number; chips?: number }) {
  const { acts } = useHomeCtx();
  const b = books.find((x) => x.bookId === cur) ?? books[0];
  if (!b)
    return (
      <Card className="kh-wwc">
        <div className="kh-ch">
          <div><div className="kh-lab">Word web</div><div className="kh-h4">No words yet</div></div>
          <button type="button" className="kh-go" aria-label="Open My words" title="Open My words" onClick={() => acts.go("words")}><Ico k="expand" w={15} /></button>
        </div>
        <div className="kh-empty kh-wwempty">
          <span>Look a word up while you read and it lands here, around the cover of its book, in the order you met it.</span>
          <button type="button" className="kh-ghost" onClick={() => acts.go("words")}>My words</button>
        </div>
        <Legend />
      </Card>
    );
  const shown = books.slice(0, chips);
  if (!shown.some((x) => x.bookId === b.bookId)) shown[shown.length - 1] = b;
  return (
    <Card className="kh-wwc">
      <div className="kh-ch">
        <div><div className="kh-lab">Word web</div><div className="kh-h4 kh-ell">{b.words.length} {b.words.length === 1 ? "word" : "words"} from {b.title}</div></div>
        <button type="button" className="kh-go" aria-label="Expand the word web" title="Expand" onClick={() => acts.web(b.bookId)}><Ico k="expand" w={15} /></button>
      </div>
      <div className="kh-chips">
        {shown.map((x) => (
          <button type="button" key={x.bookId} className="kh-bchip" aria-pressed={x.bookId === b.bookId} onClick={() => setCur(x.bookId)} title={x.title}>
            {chipName(x.title)}<b>{x.words.length}</b>
          </button>
        ))}
        {books.length > chips && <button type="button" className="kh-bchip" onClick={() => acts.web(b.bookId)}>+{books.length - chips} more</button>}
      </div>
      <svg className="kh-ww" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`Word web for ${b.title}`}>
        <Dandelion b={b} o={{ cx: w / 2, cy: h / 2 + 8, cw, R: fillR(w, h, R), f: 1, sel: null, anim: false, label: false, max: 18, onWord: (x) => acts.web(b.bookId, x.id), onHub: (x) => acts.sheet(x.bookId) }} />
      </svg>
      <Legend />
    </Card>
  );
}

const VW = 900, VH = 640;
type Cam = { k: number; tx: number; ty: number };

export function WwPage({ books, cur, setCur, sel, setSel, onClose, reload }: { books: WBook[]; cur: number | null; setCur: (id: number) => void; sel: number | null; setSel: (id: number | null) => void; onClose: () => void; reload: () => void }) {
  const { acts } = useHomeCtx();
  const [mode, setMode] = useState<"book" | "all">("book");
  const [anim, setAnim] = useState(1);
  const cam = useRef<Cam>({ k: 1, tx: 0, ty: 0 });
  const g = useRef<SVGGElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const chipsRow = useRef<HTMLDivElement>(null);
  useRow(chipsRow);
  const b = books.find((x) => x.bookId === cur) ?? books[0];
  const total = books.reduce((s, x) => s + x.words.length, 0);
  const apply = () => g.current?.setAttribute("transform", `translate(${cam.current.tx.toFixed(1)} ${cam.current.ty.toFixed(1)}) scale(${cam.current.k.toFixed(3)})`);
  const reset = () => {
    cam.current = { k: 1, tx: 0, ty: 0 };
    apply();
  };
  // a new book or mode: the seeds blow in again and the view fits
  useLayoutEffect(() => {
    reset();
    setAnim((a) => a + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [b?.bookId, mode]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (sel != null) setSel(null);
      else onClose();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [sel, setSel, onClose]);
  // drag to move, wheel to zoom around the pointer
  useEffect(() => {
    const cv = canvas.current, s = svg.current;
    if (!cv || !s) return;
    let drag: { x: number; y: number; tx: number; ty: number; u: number; moved: boolean } | null = null;
    let swallow = false;
    const down = (e: PointerEvent) => {
      if (e.button !== 0 || (e.target as Element).closest(".kh-zoom")) return;
      const r = s.getBoundingClientRect();
      drag = { x: e.clientX, y: e.clientY, tx: cam.current.tx, ty: cam.current.ty, u: Math.max(VW / r.width, VH / r.height), moved: false };
    };
    const move = (e: PointerEvent) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) > 4) {
        drag.moved = true;
        cv.classList.add("kh-dragging");
        cv.closest(".kh")?.classList.add("kh-dragging");
        try { cv.setPointerCapture(e.pointerId); } catch { /* gone */ }
      }
      if (!drag.moved) return;
      cam.current.tx = drag.tx + dx * drag.u;
      cam.current.ty = drag.ty + dy * drag.u;
      apply();
    };
    const up = () => {
      if (drag?.moved) {
        swallow = true;
        setTimeout(() => (swallow = false), 0);
      }
      cv.classList.remove("kh-dragging");
      cv.closest(".kh")?.classList.remove("kh-dragging");
      drag = null;
    };
    const click = (e: MouseEvent) => {
      if (swallow) {
        e.stopPropagation();
        e.preventDefault();
        swallow = false;
      }
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const ctm = s.getScreenCTM();
      if (!ctm) return;
      const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
      const c = cam.current, nk = Math.max(0.5, Math.min(3, c.k * (e.deltaY < 0 ? 1.12 : 1 / 1.12)));
      c.tx = pt.x - ((pt.x - c.tx) * nk) / c.k;
      c.ty = pt.y - ((pt.y - c.ty) * nk) / c.k;
      c.k = nk;
      apply();
    };
    cv.addEventListener("pointerdown", down);
    cv.addEventListener("pointermove", move);
    cv.addEventListener("pointerup", up);
    cv.addEventListener("pointercancel", up);
    cv.addEventListener("click", click, true);
    cv.addEventListener("wheel", wheel, { passive: false });
    return () => {
      cv.removeEventListener("pointerdown", down);
      cv.removeEventListener("pointermove", move);
      cv.removeEventListener("pointerup", up);
      cv.removeEventListener("pointercancel", up);
      cv.removeEventListener("click", click, true);
      cv.removeEventListener("wheel", wheel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const zoom = (z: number) => {
    if (z === 0) return reset();
    const c = cam.current, nk = Math.max(0.5, Math.min(3, c.k * (z > 0 ? 1.25 : 0.8)));
    c.tx = VW / 2 - ((VW / 2 - c.tx) * nk) / c.k;
    c.ty = VH / 2 - ((VH / 2 - c.ty) * nk) / c.k;
    c.k = nk;
    apply();
  };
  const onWord = (w: Word) => {
    if (w.bookId != null && w.bookId !== b?.bookId && mode === "book") setCur(w.bookId);
    setSel(w.id);
  };
  const onHub = (x: WBook) => {
    if (mode === "all" || x.bookId !== b?.bookId) {
      setCur(x.bookId);
      setMode("book");
      setSel(null);
    } else acts.sheet(x.bookId);
  };
  const POS = [[0.5, 0.5], [0.17, 0.27], [0.83, 0.27], [0.2, 0.77], [0.8, 0.77]];
  const allBooks = b ? [b, ...books.filter((x) => x.bookId !== b.bookId)].slice(0, 5) : [];
  const word = sel != null ? books.flatMap((x) => x.words).find((x) => x.id === sel) ?? null : null;
  return (
    <div className="kh-wwpage">
      <div className="kh-wwhead">
        <div>
          <button type="button" className="kh-back" onClick={onClose}><Stroke d={LEFT} w={15} /> Home</button>
          <h2 className="kh-h2b">Word web</h2>
          <div className="kh-meta"><b>{total}</b> {total === 1 ? "word" : "words"} from <b>{books.length}</b> {books.length === 1 ? "book" : "books"} · the book in the middle, its words around it in reading order</div>
        </div>
        <div className="kh-tools">
          <div className="kh-aseg" role="group" aria-label="Show">
            {([["book", "This book"], ["all", "All books"]] as const).map(([m, l]) => (
              <button type="button" key={m} aria-pressed={mode === m} onClick={() => { setMode(m); setSel(null); }}>{l}</button>
            ))}
          </div>
        </div>
      </div>
      <div className="kh-wwbar">
        <div className="kh-chips kh-hrow" ref={chipsRow}>
          {books.map((x) => (
            <button type="button" key={x.bookId} className="kh-bchip" aria-pressed={x.bookId === b?.bookId} onClick={() => { setCur(x.bookId); setMode("book"); setSel(null); }} title={x.title}>
              {chipName(x.title)}<b>{x.words.length}</b>
            </button>
          ))}
        </div>
        <Legend />
      </div>
      <div className="kh-wwbody">
        <div className="kh-canvas" ref={canvas}>
          <svg ref={svg} className="kh-ww" viewBox={`0 0 ${VW} ${VH}`} preserveAspectRatio="xMidYMid meet">
            <g ref={g} key={anim}>
              {b && mode === "book" && <Dandelion b={b} o={{ cx: VW / 2, cy: VH / 2, cw: 70, R: Math.min(VW, VH) * 0.36, f: 1.25, sel, anim: true, label: false, onWord, onHub }} />}
              {mode === "all" &&
                allBooks.map((x, i) => (
                  <Dandelion key={x.bookId} b={x} o={{ cx: VW * POS[i][0], cy: VH * POS[i][1], cw: i === 0 ? 44 : 30, R: i === 0 ? 118 : 84, f: i === 0 ? 1 : 0.9, sel, anim: true, label: true, max: i === 0 ? 24 : 14, onWord, onHub }} />
                ))}
            </g>
          </svg>
          <div className="kh-zoom">
            <button type="button" aria-label="Zoom in" onClick={() => zoom(1)}>+</button>
            <button type="button" aria-label="Zoom out" onClick={() => zoom(-1)}>−</button>
            <button type="button" aria-label="Fit" className="kh-fit" onClick={() => zoom(0)}>fit</button>
          </div>
          <span className="kh-hint">Drag to move · scroll to zoom · click a word{mode === "all" && books.length > 5 ? ` · the 5 books with most words` : ""}</span>
        </div>
        {word ? <WordPanel w={word} onClear={() => setSel(null)} reload={reload} /> : b ? <BookPanel b={b} onWord={(x) => setSel(x.id)} /> : <div />}
      </div>
    </div>
  );
}

function WordPanel({ w, onClear, reload }: { w: Word; onClear: () => void; reload: () => void }) {
  const { acts } = useHomeCtx();
  const st = wordState(w);
  const [busy, setBusy] = useState(false);
  return (
    <Card className="kh-wpanel">
      <div className="kh-lab kh-ell">Word · {w.bookTitle ?? "a book"}</div>
      <div className="kh-word">{w.word}</div>
      <div className="kh-mean">{w.meaning ?? <span className="kh-mute">No meaning saved yet: open My words to look it up.</span>}</div>
      <div className="kh-mute kh-13">Found in {w.bookTitle ?? "a book"}{place(w) ? `, at ${place(w)}` : ""}</div>
      <div className="kh-stnow"><i className="kh-dot" style={{ background: `var(--kh-${ST[st]})` }} />{STATE_NAME[st]}</div>
      <div className="kh-btns">
        {w.bookId != null && <button type="button" className="kh-open" onClick={() => acts.open(w.bookId!, w.cfi)}>Open in the book</button>}
        {st !== "learned" && (
          <button
            type="button"
            className="kh-ghost"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await words.answer(w.id, true, w.reviewedAt == null).catch(() => null);
              emit("words-changed").catch(() => {});
              reload();
              setBusy(false);
            }}
          >
            I know it
          </button>
        )}
        <button type="button" className="kh-ghost" onClick={onClear}>All words</button>
      </div>
    </Card>
  );
}

function BookPanel({ b, onWord }: { b: WBook; onWord: (w: Word) => void }) {
  const { acts } = useHomeCtx();
  const book = useBook(b.bookId);
  const url = useCoverUrl(b.bookId);
  const c = (s: WordState) => b.words.filter((x) => wordState(x) === s).length;
  const [c1, c2] = paletteOf(b.title, b.author);
  return (
    <Card className="kh-wpanel">
      <div className="kh-wph" role="button" tabIndex={0} onClick={() => acts.sheet(b.bookId)} onKeyDown={(e) => e.key === "Enter" && acts.sheet(b.bookId)} aria-label={`${b.title}: the book's page`}>
        <div className="kh-cov" style={url ? undefined : { background: `linear-gradient(160deg, ${c1}, ${c2})` }}>{url && <img src={url} alt="" draggable={false} />}</div>
        <div>
          <div className="kh-lab">In the middle</div>
          <b className="kh-wpt">{b.title}</b>
          <div className="kh-mute kh-125">{book ? `${Math.round((book.fraction ?? 0) * 100)}% read` : b.author ?? ""}</div>
        </div>
      </div>
      <div className="kh-small3">
        <div><b>{c("new")}</b><span>New</span></div>
        <div><b>{c("learning")}</b><span>Learning</span></div>
        <div><b>{c("learned")}</b><span>Learned</span></div>
      </div>
      <div className="kh-lab">In reading order</div>
      <div className="kh-wlist">
        {b.words.map((w) => (
          <button type="button" key={w.id} onClick={() => onWord(w)}>
            <i className="kh-dot" style={{ background: `var(--kh-${ST[wordState(w)]})` }} />
            {w.word}
            <small>{place(w)}</small>
          </button>
        ))}
      </div>
    </Card>
  );
}
