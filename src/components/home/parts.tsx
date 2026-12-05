// Home's small parts (the board's card, its round ↗ button, count-ups, rings, covers, the tooltip), shared by every
// widget in components/home. Class names all start with `kh-` (Home's own, never the app's .bk, .chip, .heat...).
import { createContext, useContext, useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { bookKey, fileUrl, type Book } from "../../lib/api";
import { useCustom, paletteOf } from "../Cover";
import { fmtHM, fmtInt } from "../../lib/home";

// ---------- the books on this PC, by id (one map for every cover on the page) ----------
export const BooksCtx = createContext<Map<number, Book>>(new Map());
export const useBook = (id: number | null | undefined) => {
  const m = useContext(BooksCtx);
  return id == null ? undefined : m.get(id);
};

// ---------- icons (the board's own strokes) ----------
const ICO: Record<string, string> = {
  overview: "M2.5 2.5h5.5v5.5H2.5zM10 2.5h5.5v3H10zM10 7.5h5.5v8H10zM2.5 10h5.5v5.5H2.5z",
  shelf: "M3 3h3v12H3zM7.5 3h3v12h-3zM12 4.2l2.8-.7 2 11.2-2.8.6zM2 15.5h14",
  stats: "M3 15V9M7 15V4M11 15v-7M15 15V6M2 15.5h14",
  expand: "M10 3h5v5M8 15H3v-5M15 3l-5 5M3 15l5-5",
};
export function Ico({ k, w = 16 }: { k: keyof typeof ICO | string; w?: number }) {
  return (
    <svg width={w} height={w} viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
      <path d={ICO[k]} />
    </svg>
  );
}
export function Stroke({ d, w = 14 }: { d: string; w?: number }) {
  return (
    <svg width={w} height={w} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
export const ARROW = "M5 11 11 5M6 5h5v5";
export const LEFT = "M10 3 5 8l5 5";
export const RIGHT = "M6 3l5 5-5 5";

/** The round ↗ in a card's corner: opens that card's page. */
export function Go({ to, onClick }: { to: string; onClick: () => void }) {
  return (
    <button type="button" className="kh-go" aria-label={`Open ${to}`} title={`Open ${to}`} onClick={onClick}>
      <Stroke d={ARROW} />
    </button>
  );
}

export function Card({ className = "", style, children }: { className?: string; style?: CSSProperties; children: ReactNode }) {
  return (
    <section className={`kh-card ${className}`} style={style}>
      {children}
    </section>
  );
}

export function Head({ lab, title, children }: { lab: string; title?: ReactNode; children?: ReactNode }) {
  return (
    <div className="kh-ch">
      {title != null ? (
        <div>
          <div className="kh-lab">{lab}</div>
          <div className="kh-h4">{title}</div>
        </div>
      ) : (
        <span className="kh-lab">{lab}</span>
      )}
      {children}
    </div>
  );
}

export function Dot({ c, sq }: { c: string; sq?: boolean }) {
  return <span className="kh-dot" style={{ background: c, borderRadius: sq ? 2 : undefined }} />;
}

// ---------- count-ups: from zero the first time they come into view, landing on the real figure ----------
const ease = (k: number) => 1 - Math.pow(1 - k, 3);
export type NumFmt = "hm" | "int" | "d1";
const fmtN = (v: number, f: NumFmt) => (f === "hm" ? fmtHM(v) : f === "d1" ? v.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : fmtInt(v));
/** `value` in minutes for "hm". Remount it (a new key) to count again. */
/** Figures that have counted up once this run (by name and period): a layout switch or a reload shows them at once. */
const counted = new Set<string>();
export function CountUp({ value, f = "int", id }: { value: number; f?: NumFmt; id?: string }) {
  const el = useRef<HTMLSpanElement>(null);
  const done = useRef(id != null && counted.has(id));
  const target = useRef(value);
  target.current = value;
  useLayoutEffect(() => {
    const node = el.current;
    if (!node) return;
    if (done.current) {
      node.textContent = fmtN(value, f);
      return;
    }
    node.textContent = fmtN(0, f);
    let raf = 0;
    const io = new IntersectionObserver(
      (es) => {
        if (!es.some((e) => e.isIntersecting) || done.current) return;
        done.current = true;
        if (id != null) counted.add(id);
        io.disconnect();
        const t0 = performance.now();
        const step = (t: number) => {
          const k = Math.min(1, (t - t0) / 800);
          node.textContent = fmtN(target.current * ease(k), f);
          if (k < 1) raf = requestAnimationFrame(step);
          else node.textContent = fmtN(target.current, f);
        };
        raf = requestAnimationFrame(step);
      },
      { threshold: 0.2 },
    );
    io.observe(node);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, f]);
  return <span ref={el} className="kh-num" data-n={value} />;
}

// ---------- rings and bars ----------
export function Ring({ pct, size, sw, col }: { pct: number; size: number; sw: number; col: string }) {
  const r = (size - sw) / 2, c = 2 * Math.PI * r, p = Math.max(0, Math.min(1, pct));
  return (
    <svg className="kh-ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" style={{ stroke: "var(--kh-faint)" }} strokeWidth={sw} />
      {p > 0 && (
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          style={{ stroke: col }}
          strokeWidth={sw}
          strokeLinecap="round"
          strokeDasharray={`${(c * p).toFixed(1)} ${c.toFixed(1)}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      )}
    </svg>
  );
}
export function Prog({ p, style }: { p: number; style?: CSSProperties }) {
  return (
    <div className="kh-prog" style={style}>
      <i style={{ width: `${Math.max(0, Math.min(100, p))}%` }} />
    </div>
  );
}
export const pct = (f: number | null | undefined) => Math.round(Math.max(0, Math.min(1, f ?? 0)) * 100);

// ---------- covers: the book's picture (or its custom one), else a drawn cover in the app's colours ----------
export function HCover({ id, title, author, style, tip }: { id: number | null; title: string; author?: string | null; style?: CSSProperties; tip?: string }) {
  const book = useBook(id);
  const custom = useCustom(book ? [bookKey(book), book.grimmoryId != null ? `g:${book.grimmoryId}` : null, `b:${book.id}`] : []);
  const pic = custom ?? book?.cover ?? null;
  if (pic)
    return (
      <div className="kh-cov" style={style} data-tip={tip}>
        <img src={fileUrl(pic)} alt="" loading="lazy" draggable={false} />
      </div>
    );
  const [c1, c2, ct] = paletteOf(title, author ?? book?.author ?? null);
  return (
    <div className="kh-cov kh-dcov" style={{ ...style, background: `linear-gradient(160deg, ${c1}, ${c2})`, color: ct }} data-tip={tip}>
      <b>{title}</b>
    </div>
  );
}

/** A book's picture as a URL (its custom cover first), or null when it has none. */
export function useCoverUrl(id: number | null) {
  const book = useBook(id);
  const custom = useCustom(book ? [bookKey(book), book.grimmoryId != null ? `g:${book.grimmoryId}` : null, `b:${book.id}`] : []);
  const pic = custom ?? book?.cover ?? null;
  return pic ? fileUrl(pic) : null;
}

// ---------- the tooltip: one box for the page, moved by hand (no re-render on every mouse move) ----------
export function useTip(root: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const box = document.createElement("div");
    box.className = "kh-tipbox";
    box.setAttribute("role", "tooltip");
    document.body.appendChild(box);
    let shown = "";
    const move = (e: MouseEvent) => {
      const t = (e.target as Element | null)?.closest?.("[data-tip]") as HTMLElement | null;
      const s = t && el.contains(t) && !el.classList.contains("kh-dragging") ? t.dataset.tip ?? "" : "";
      if (!s) {
        if (shown) { box.style.display = "none"; shown = ""; }
        return;
      }
      if (s !== shown) { box.textContent = s; shown = s; box.style.display = "block"; }
      const w = box.offsetWidth;
      box.style.transform = `translate(${Math.round(Math.min(e.clientX + 12, innerWidth - w - 8))}px, ${Math.round(Math.max(4, e.clientY - 38))}px)`;
    };
    const hide = () => { box.style.display = "none"; shown = ""; };
    el.addEventListener("mousemove", move);
    el.addEventListener("mouseleave", hide);
    el.addEventListener("wheel", hide, { passive: true });
    window.addEventListener("blur", hide);
    return () => {
      el.removeEventListener("mousemove", move);
      el.removeEventListener("mouseleave", hide);
      el.removeEventListener("wheel", hide);
      window.removeEventListener("blur", hide);
      box.remove();
    };
  }, [root]);
}

// ---------- a sideways row: the wheel scrolls it sideways (smoothly), the page takes the wheel at either end;
// a mouse drag scrolls it too, and a drag never counts as a click ----------
type Glide = HTMLElement & { _to?: number; _gliding?: boolean };
function glide(el: Glide, d: number, after: () => void) {
  const max = el.scrollWidth - el.clientWidth;
  el._to = Math.max(0, Math.min(max, (el._gliding ? el._to ?? el.scrollLeft : el.scrollLeft) + d));
  if (el._gliding) return;
  el._gliding = true;
  el.style.scrollBehavior = "auto";
  const done = () => {
    el.scrollLeft = el._to ?? el.scrollLeft;
    el._gliding = false;
    el.style.scrollBehavior = "";
    after();
  };
  const step = () => {
    const diff = (el._to ?? 0) - el.scrollLeft;
    if (Math.abs(diff) < 1) return done();
    // a scaled row snaps scrollLeft to whole pixels: always move at least one, and stop if it didn't move at all
    const before = el.scrollLeft;
    el.scrollLeft += Math.sign(diff) * Math.max(1, Math.abs(diff) * 0.22);
    if (el.scrollLeft === before) return done();
    after();
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
export function useRow(ref: React.RefObject<HTMLElement | null>, onMove: () => void = () => {}) {
  const cb = useRef(onMove);
  cb.current = onMove;
  useEffect(() => {
    const row = ref.current as Glide | null;
    if (!row) return;
    const after = () => cb.current();
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey) return;
      const k = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? row.clientWidth : 1, dy = e.deltaY * k, dx = e.deltaX * k;
      if (Math.abs(dx) >= Math.abs(dy)) return; // a sideways swipe on a trackpad scrolls it already
      const max = row.scrollWidth - row.clientWidth, at = row._gliding ? row._to ?? row.scrollLeft : row.scrollLeft;
      if ((dy > 0 && at < max - 2) || (dy < 0 && at > 2)) {
        e.preventDefault();
        glide(row, dy, after);
      }
    };
    let drag: { x: number; l: number; moved: boolean; id: number } | null = null;
    let swallow = false;
    const down = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      drag = { x: e.clientX, l: row.scrollLeft, moved: false, id: e.pointerId };
    };
    const move = (e: PointerEvent) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      if (!drag.moved && Math.abs(dx) > 4) {
        drag.moved = true;
        row.classList.add("kh-dragging");
        row.closest(".kh")?.classList.add("kh-dragging");
        try { row.setPointerCapture(drag.id); } catch { /* the pointer may be gone */ }
      }
      if (drag.moved) {
        row.scrollLeft = drag.l - dx;
        after();
      }
    };
    const up = () => {
      if (!drag) return;
      if (drag.moved) swallow = true;
      row.classList.remove("kh-dragging");
      row.closest(".kh")?.classList.remove("kh-dragging");
      drag = null;
      setTimeout(() => (swallow = false), 0);
    };
    const click = (e: MouseEvent) => {
      if (swallow) {
        e.preventDefault();
        e.stopPropagation();
        swallow = false;
      }
    };
    const scroll = () => after();
    row.addEventListener("wheel", wheel, { passive: false });
    row.addEventListener("pointerdown", down);
    row.addEventListener("pointermove", move);
    row.addEventListener("pointerup", up);
    row.addEventListener("pointercancel", up);
    row.addEventListener("click", click, true);
    row.addEventListener("scroll", scroll, { passive: true });
    after();
    return () => {
      row.removeEventListener("wheel", wheel);
      row.removeEventListener("pointerdown", down);
      row.removeEventListener("pointermove", move);
      row.removeEventListener("pointerup", up);
      row.removeEventListener("pointercancel", up);
      row.removeEventListener("click", click, true);
      row.removeEventListener("scroll", scroll);
    };
  }, [ref]);
}
/** Scrolls a row by `d` px with the same glide (the ‹ › buttons). */
export function glideBy(el: HTMLElement | null, d: number, after: () => void) {
  if (el) glide(el as Glide, d, after);
}

/** Clicks and Enter / Space on a non-button element that acts like one. */
export const press = (fn: () => void) => ({
  role: "button" as const,
  tabIndex: 0,
  onClick: fn,
  onKeyDown: (e: React.KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      fn();
    }
  },
});
