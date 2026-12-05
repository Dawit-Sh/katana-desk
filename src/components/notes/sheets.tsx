// The Notes sheets (the board's peekSheet, reviewSheet and Edit kinds) over a veil, and the Export menu (exportBtn).
// A sheet sits in a box of its own on <body> (a .kh box with Home's colours), so nothing on the page clips it;
// Escape, a click on the veil, ✕ and the app's Back all close it.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useBackClose } from "../../lib/back";
import { useHomePrefs } from "../home/prefs";
import { KIND_COLOURS, kindOf, newKindId, notes, peekSplit, placeShort, removeKind, type Kind, type Note, type Peek } from "../../lib/notes";
import { HCover } from "../home/parts";
import { NCard, NICON, NIco, noteDay, type CardActs } from "./cards";
import { useKinds } from "./kinds";

const kv = (k: Kind) => ({ "--k": k.color }) as CSSProperties;

// sheets open one over another (a guide over the Devices sheet): Escape closes only the top one
const veils: object[] = [];

/** A sheet over a veil, on <body>. */
export function Veil({ label, onClose, className = "", children, back = "notes-sheet" }: { label: string; onClose: () => void; className?: string; children: ReactNode; back?: string }) {
  const colour = useHomePrefs((p) => p.colour);
  const box = useRef<HTMLDivElement>(null);
  // the latest onClose, so a parent that re-renders (a countdown) doesn't move the focus every time
  const close = useRef(onClose);
  close.current = onClose;
  useBackClose(back, true, onClose);
  useEffect(() => {
    const me = {};
    veils.push(me);
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && veils[veils.length - 1] === me) {
        e.preventDefault();
        e.stopPropagation();
        close.current();
      }
    };
    document.addEventListener("keydown", esc, true);
    const was = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>("button.kh-open, button, [tabindex]")?.focus({ preventScroll: true });
    return () => {
      veils.splice(veils.indexOf(me), 1);
      document.removeEventListener("keydown", esc, true);
      was?.focus?.({ preventScroll: true });
    };
  }, []);
  return createPortal(
    <div className="kh kn-portal" data-col={colour}>
      <div className="kn-veil" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <div className={`kn-sheet ${className}`} role="dialog" aria-modal="true" aria-label={label} ref={box}>
          <button type="button" className="kn-x" aria-label="Close" title="Close" onClick={onClose}>
            ✕
          </button>
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}

// ---------- the peek: the page around the passage, marked in its kind's colour; what's past his place stays hidden ----------

export function PeekSheet({ n, title, canOpen, onOpen, onClose }: { n: Note; title: string; canOpen: boolean; onOpen: (n: Note) => void; onClose: () => void }) {
  const kinds = useKinds((s) => s.kinds);
  const k = kindOf(kinds, n.kind);
  const [p, setP] = useState<Peek | null | "wait">("wait");
  useEffect(() => {
    let live = true;
    notes
      .peek(n.id)
      .then((x) => live && setP(x))
      .catch(() => live && setP(null));
    return () => {
      live = false;
    };
  }, [n.id]);
  const pl = placeShort(n);
  let page: ReactNode;
  if (p === "wait") page = <div className="kn-pwait">Finding the page…</div>;
  else if (!p)
    page = (
      <div className="kn-ppin">
        <p className="kn-pp">
          <mark>{n.text}</mark>
        </p>
        <p className="kn-phid">
          <NIco d={NICON.eye} w={14} />
          Only the passage: the page around it can't be read from this book here.
        </p>
      </div>
    );
  else {
    const [a, m, z] = peekSplit(p, n.text);
    page = (
      <div className="kn-ppin">
        {p.before && <p className="kn-pb">{p.before}</p>}
        <p className="kn-pp">
          {a}
          <mark>{m}</mark>
          {z}
        </p>
        {p.hidden ? (
          <p className="kn-phid">
            <NIco d={NICON.eye} w={14} />
            The rest stays hidden: you haven't read past here yet.
          </p>
        ) : (
          p.after && <p className="kn-pa">{p.after}</p>
        )}
      </div>
    );
  }
  return (
    <Veil label={`The passage in ${title}`} onClose={onClose} back="notes-peek">
      <div className="kn-pkh">
        <HCover id={n.bookId} title={title} />
        <div>
          <b>{title}</b>
          <small>
            {pl ? `${pl} · ` : ""}kept {noteDay(n.createdAt)}
          </small>
        </div>
      </div>
      <div className="kn-ppage" style={kv(k)}>
        {page}
      </div>
      <div className="kn-pknote" style={kv(k)}>
        <span className="kn-nk">
          <i />
          {k.name}
          {n.note ? " · your note" : ""}
        </span>
        {n.note && <p>{n.note}</p>}
      </div>
      <div className="kn-pkb">
        <button type="button" className="kh-open" disabled={!canOpen} title={canOpen ? undefined : "This book isn't on this PC"} onClick={() => canOpen && onOpen(n)}>
          Open in the book
        </button>
        <button type="button" className="kh-ghost" onClick={onClose}>
          Close
        </button>
      </div>
    </Veil>
  );
}

// ---------- Review: three cards a day; Keep = back in a month, Let it go = out of Review ----------

export function ReviewSheet({ titleOf, canOpen, acts, onClose, onChanged }: { titleOf: (id: number) => string; canOpen: (n: Note) => boolean; acts: CardActs; onClose: () => void; onChanged: () => void }) {
  const kinds = useKinds((s) => s.kinds);
  const [q, setQ] = useState<Note[] | null>(null);
  const [i, setI] = useState(0);
  const [kept, setKept] = useState(0);
  const [gone, setGone] = useState(0);
  const [more, setMore] = useState(false);
  const [said, setSaid] = useState("");
  const [err, setErr] = useState("");
  const load = () => {
    setQ(null);
    setI(0);
    setKept(0);
    setGone(0);
    setSaid("");
    notes
      .reviewQueue(3)
      .then(setQ)
      .catch((e) => {
        setErr(String(e));
        setQ([]);
      });
  };
  useEffect(load, []);
  // once the three are done: are there more waiting?
  useEffect(() => {
    if (!q || !q.length || i < q.length) return;
    notes.reviewQueue(3).then((x) => setMore(x.length > 0)).catch(() => setMore(false));
  }, [q, i]);
  const mark = async (keep: boolean) => {
    if (!q) return;
    const n = q[i];
    try {
      await notes.reviewMark(n.id, keep);
      if (keep) setKept((x) => x + 1);
      else setGone((x) => x + 1);
      setSaid(keep ? "Kept: it comes back in Review in a month" : "Let go: it stays in Notes, out of Review");
      setI((x) => x + 1);
      onChanged();
    } catch (e) {
      setErr(String(e));
    }
  };
  const bar = (on: number) => (
    <div className="kn-rvbar" aria-hidden="true">
      {(q ?? [0, 0, 0]).map((_, j) => (
        <i key={j} className={j < on ? "on" : ""} />
      ))}
    </div>
  );
  let body: ReactNode;
  if (!q) body = <div className="kn-pwait">Picking today's cards…</div>;
  else if (!q.length)
    body = (
      <>
        <div className="kh-lab">Review</div>
        <h3 className="kn-rvh">Nothing to review today</h3>
        <div className="kh-mute">{err || "Cards you keep come back here a month later; new cards join as you keep them."}</div>
        <div className="kn-pkb">
          <button type="button" className="kh-open" onClick={onClose}>
            Close
          </button>
        </div>
      </>
    );
  else if (i >= q.length)
    body = (
      <>
        {bar(q.length)}
        <div className="kh-lab">Review</div>
        <h3 className="kn-rvh">That's today's {q.length === 3 ? "three" : q.length === 2 ? "two" : "one"}</h3>
        <div className="kh-mute">
          Kept {kept}, let {gone} go. Kept cards come back in a month; the others stay in Notes but leave Review.
        </div>
        <div className="kn-pkb">
          {more && (
            <button type="button" className="kh-open" onClick={load}>
              Three more
            </button>
          )}
          <button type="button" className={more ? "kh-ghost" : "kh-open"} onClick={onClose}>
            Close
          </button>
        </div>
      </>
    );
  else {
    const n = q[i];
    body = (
      <>
        {bar(i + 1)}
        <div className="kh-lab">
          Review · {i + 1} of {q.length}
        </div>
        <NCard n={n} kinds={kinds} book={titleOf(n.bookId)} acts={acts} canOpen={canOpen(n)} />
        <div className="kn-pkb">
          <button type="button" className="kh-open" onClick={() => mark(true)} title="It comes back in Review in a month">
            Keep
          </button>
          <button type="button" className="kh-ghost" onClick={() => mark(false)} title="It stays in Notes, out of Review">
            Let it go
          </button>
        </div>
        {(said || err) && <div className={`kn-xmsg${err ? " bad" : ""}`} style={{ margin: 0 }}>{err || said}</div>}
      </>
    );
  }
  return (
    <Veil label="Review" onClose={onClose} className="kn-rvw" back="notes-review">
      {body}
    </Veil>
  );
}

// ---------- Edit kinds: rename, recolour, add; removing one makes its cards Highlights ----------

export function EditKindsSheet({ list, onClose, onSaved }: { list: Note[]; onClose: () => void; onSaved: () => void }) {
  const saved = useKinds((s) => s.kinds);
  const save = useKinds((s) => s.save);
  const [ks, setKs] = useState<Kind[]>(saved);
  const [open, setOpen] = useState<string | null>(null);
  const [ask, setAsk] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [newId, setNewId] = useState<string | null>(null);
  const count = (id: string) => list.filter((n) => n.kind === id).length;
  const set = (id: string, p: Partial<Kind>) => setKs((x) => x.map((k) => (k.id === id ? { ...k, ...p } : k)));
  const add = () => {
    const used = new Set(ks.map((k) => k.color.toLowerCase()));
    const color = KIND_COLOURS.find((c) => !used.has(c)) ?? KIND_COLOURS[ks.length % KIND_COLOURS.length];
    const id = newKindId("New kind", ks);
    // a new kind goes just above Highlight, which stays last
    const hl = ks.findIndex((k) => k.id === "hl");
    const k = { id, name: "New kind", color };
    setKs(hl < 0 ? [...ks, k] : [...ks.slice(0, hl), k, ...ks.slice(hl)]);
    setNewId(id);
  };
  const remove = (id: string) => {
    setKs((x) => x.filter((k) => k.id !== id));
    setAsk(null);
  };
  const go = async () => {
    const clean = ks.map((k) => ({ ...k, name: k.name.trim() || "Untitled" }));
    setBusy(true);
    try {
      // the cards of a kind that went become Highlights (the Rust side does it too; this keeps them right either way)
      const gone = saved.filter((k) => !clean.some((c) => c.id === k.id)).map((k) => k.id);
      let moved: number[] = [];
      for (const id of gone) moved = moved.concat(removeKind(saved, list, id).moved);
      await save(clean);
      for (const id of moved) await notes.update(id, { kind: "hl" }).catch(() => {});
      onSaved();
      onClose();
    } catch (e) {
      setErr(String(e));
    } finally {
      setBusy(false);
    }
  };
  const same = JSON.stringify(ks) === JSON.stringify(saved);
  return (
    <Veil label="Edit kinds" onClose={onClose} back="notes-kinds">
      <div className="kh-lab">Notes</div>
      <h3>Edit kinds</h3>
      <div className="kh-mute">Name them the way you sort your thoughts. A kind you remove turns its cards into Highlights; Highlight itself stays.</div>
      <div className="kn-klist">
        {ks.map((k) => {
          const c = count(k.id);
          return (
            <div key={k.id} className="kn-krow" style={kv(k)}>
              <button type="button" className="kn-swatch" aria-label={`Colour of ${k.name}`} aria-expanded={open === k.id} title="Change its colour" onClick={() => setOpen(open === k.id ? null : k.id)} />
              <input
                value={k.name}
                aria-label="Name"
                maxLength={28}
                ref={(el) => {
                  if (el && newId === k.id) {
                    el.focus();
                    el.select();
                    setNewId(null);
                  }
                }}
                onChange={(e) => set(k.id, { name: e.target.value })}
              />
              <small>
                {c} {c === 1 ? "card" : "cards"}
              </small>
              <button type="button" className="kn-krm" disabled={k.id === "hl"} onClick={() => (c ? setAsk(k.id) : remove(k.id))}>
                Remove
              </button>
              {open === k.id && (
                <div className="kn-cols" role="group" aria-label={`Colour of ${k.name}`}>
                  {KIND_COLOURS.map((col) => (
                    <button type="button" key={col} style={{ "--k": col } as CSSProperties} aria-pressed={k.color.toLowerCase() === col} aria-label={col} title={col} onClick={() => set(k.id, { color: col })} />
                  ))}
                </div>
              )}
              {ask === k.id && (
                <div className="kn-ask" style={{ gridColumn: "1 / -1" }}>
                  <span>
                    Remove {k.name}? Its {c} {c === 1 ? "card becomes a Highlight" : "cards become Highlights"} (the cards stay).
                  </span>
                  <div className="kn-pkb">
                    <button type="button" className="kh-open" onClick={() => remove(k.id)}>
                      Remove {k.name}
                    </button>
                    <button type="button" className="kh-ghost" onClick={() => setAsk(null)}>
                      Keep it
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
        <button type="button" className="kn-kadd" onClick={add}>
          <NIco d={NICON.plus} w={14} />
          Add a kind
        </button>
      </div>
      {err && <div className="kn-xmsg bad" style={{ margin: 0 }}>{err}</div>}
      <div className="kn-pkb">
        <button type="button" className="kh-open" disabled={busy || same} onClick={go}>
          {busy ? "Saving…" : "Save kinds"}
        </button>
        <button type="button" className="kh-ghost" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Veil>
  );
}

// ---------- the Export menu ----------

export type ExportItem = { id: string; label: string; sub: string; saves: string; run: () => Promise<string | null> };
/** The Export button and its menu: each item asks where, saves, and says where it went. */
export function ExportMenu({ items }: { items: ExportItem[] }) {
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", off);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", off);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const run = async (it: ExportItem) => {
    setBusy(it.id);
    setMsg(null);
    try {
      const t = await it.run();
      if (t) setMsg({ t });
    } catch (e) {
      setMsg({ t: `Couldn't save: ${String(e)}`, bad: true });
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="kn-xbox" ref={box}>
      <button
        type="button"
        className="kn-tbtn"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => {
          setOpen((o) => !o);
          setMsg(null);
        }}
      >
        <NIco d={NICON.export} />
        Export
      </button>
      {open && (
        <div className="kn-xpop" role="menu" aria-label="Export">
          <div className="kh-lab">Export</div>
          {items.map((it) => (
            <button type="button" role="menuitem" key={it.id} title={it.saves} disabled={busy != null} onClick={() => run(it)}>
              <b>{busy === it.id ? "Saving…" : it.label}</b>
              <small>{it.sub}</small>
            </button>
          ))}
          {msg && <div className={`kn-xmsg${msg.bad ? " bad" : ""}`}>{msg.t}</div>}
        </div>
      )}
    </div>
  );
}
