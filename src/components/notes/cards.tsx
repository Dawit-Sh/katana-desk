// A note as an index card (the board's ncard): its kind on a coloured top line, the passage kept apart from what he
// wrote, its #tags, where it is in the book and "In the book". The small one (nmini) is the Journal's: his own words
// only, the passage stays behind "In the book". And the kind chips over the Notes page.
import type { CSSProperties } from "react";
import { dayKey, dayLabel } from "../../lib/home";
import { kindOf, placeShort, type Kind, type Note } from "../../lib/notes";
import { chapterTag, clock } from "../../lib/home";

export const NICON = {
  arrow: "M5 11 11 5M6 5h5v5",
  export: "M8 2.5v8M4.8 7.5 8 10.7l3.2-3.2M3 13.5h10",
  review: "M13 8A5 5 0 1 1 11.5 4.5M13 2.5v3h-3",
  search: "M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10zM11 11l4 4",
  eye: "M2 8s2.2-4 6-4 6 4 6 4-2.2 4-6 4-6-4-6-4zM8 6.3a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4z",
  pen: "M3 13l1-3.2 6.6-6.6 2.2 2.2L6.2 12z",
  plus: "M8 3v10M3 8h10",
  back: "M10 3 5 8l5 5",
};
export function NIco({ d, w = 15 }: { d: string; w?: number }) {
  return (
    <svg width={w} height={w} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const kv = (k: Kind) => ({ "--k": k.color }) as CSSProperties;
/** "Sun 29 Nov" (and the year when it isn't this one) */
export function noteDay(ms: number): string {
  const d = new Date(ms), s = dayLabel(dayKey(d));
  return d.getFullYear() === new Date().getFullYear() ? s : `${s} ${d.getFullYear()}`;
}

export type CardActs = {
  /** the page around the passage (the peek) */
  peek: (n: Note) => void;
  /** the book at the card's place */
  open: (n: Note) => void;
  /** every card with this tag */
  tag: (t: string) => void;
};

/** "In the book": the peek for a passage, the book itself for a note at a place. */
function InBook({ n, acts, can }: { n: Note; acts: CardActs; can: boolean }) {
  if (n.text)
    return (
      <button type="button" className="kn-peek" onClick={() => acts.peek(n)} title="See it in the book">
        In the book <NIco d={NICON.arrow} w={11} />
      </button>
    );
  return (
    <button type="button" className="kn-peek" disabled={!can} onClick={() => can && acts.open(n)} title={can ? "Open the book at this note" : "This book isn't on this PC"}>
      In the book <NIco d={NICON.arrow} w={11} />
    </button>
  );
}

export function NCard({ n, kinds, book, focus, acts, canOpen }: { n: Note; kinds: Kind[]; book?: string | null; focus?: boolean; acts: CardActs; canOpen: boolean }) {
  const k = kindOf(kinds, n.kind);
  const day = noteDay(n.createdAt);
  const pl = placeShort(n);
  return (
    <article className={`kn-card${focus ? " focus" : ""}`} style={kv(k)} data-nid={n.id}>
      <div className="kn-nhead">
        <span className="kn-nk">
          <i />
          {k.name}
        </span>
        <span className="kn-when" title={book ? `${book} · ${day}` : day}>{book ? `${book} · ${day.replace(/^\w{3} /, "")}` : day}</span>
      </div>
      {n.text && (
        <blockquote
          className="kn-pass"
          role="button"
          tabIndex={0}
          title="See it in the book"
          onClick={() => acts.peek(n)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              acts.peek(n);
            }
          }}
        >
          <mark>{n.text}</mark>
        </blockquote>
      )}
      {n.note && <p className="kn-note">{n.note}</p>}
      <div className="kn-foot">
        {n.tags.map((t) => (
          <button type="button" key={t} className="kn-tag" title={`Every card tagged #${t}`} onClick={() => acts.tag(t)}>
            #{t}
          </button>
        ))}
        {pl && <span className="kn-pl">{pl}</span>}
        <InBook n={n} acts={acts} can={canOpen} />
      </div>
    </article>
  );
}

/** The Journal's small card: the kind, the time, his own words (never the passage), the book and place. */
export function NMini({ n, kinds, title, acts, canOpen }: { n: Note; kinds: Kind[]; title: string; acts: CardActs; canOpen: boolean }) {
  const k = kindOf(kinds, n.kind);
  const pl = placeShort(n), ch = chapterTag(n.chapter);
  return (
    <div className="kj-nmini" style={kv(k)}>
      <div className="kn-nhead">
        <span className="kn-nk">
          <i />
          {k.name}
        </span>
        <span className="kn-when">{clock(n.createdAt)}</span>
      </div>
      <div className="kj-nmt">{n.note ? n.note : <span className="kh-mute">A passage you kept{ch ? ` in ${ch}` : ""}</span>}</div>
      <div className="kj-nmf">
        <span className="kn-pl" style={{ margin: 0 }} title={`${title}${pl ? ` · ${pl}` : ""}`}>
          {title}
          {pl ? ` · ${pl}` : ""}
        </span>
        <InBook n={n} acts={acts} can={canOpen} />
      </div>
    </div>
  );
}

/** All, each kind that has cards (with its count), and Edit kinds. */
export function KindChips({ list, kinds, kind, setKind, onEdit }: { list: Note[]; kinds: Kind[]; kind: string; setKind: (k: string) => void; onEdit: () => void }) {
  const count = new Map<string, number>();
  for (const n of list) count.set(n.kind, (count.get(n.kind) ?? 0) + 1);
  const shown = [...kinds.filter((k) => count.get(k.id)), ...[...count.keys()].filter((id) => !kinds.some((k) => k.id === id)).map((id) => kindOf(kinds, id))];
  return (
    <div className="kn-chips" role="group" aria-label="Kinds">
      <button type="button" className="kn-chip" aria-pressed={kind === "all"} onClick={() => setKind("all")}>
        All<b>{list.length}</b>
      </button>
      {shown.map((k) => (
        <button type="button" key={k.id} className="kn-chip" aria-pressed={kind === k.id} style={kv(k)} onClick={() => setKind(kind === k.id ? "all" : k.id)}>
          <i />
          {k.name}
          <b>{count.get(k.id) ?? 0}</b>
        </button>
      ))}
      <button type="button" className="kn-chip kn-kedit" onClick={onEdit} title="Rename, recolour, add or remove kinds">
        <NIco d={NICON.pen} w={13} />
        Edit kinds
      </button>
    </div>
  );
}
