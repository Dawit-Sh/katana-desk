// Notes (round 3, 2026-12-05): every passage he kept and every thought he wrote, as index cards, the approved
// board's notesPage (katana-dashboard.html). Three views: By book (the chapters in reading order), All cards (newest
// first) and By kind (a box each); kind chips, #tags, a search; Review (three cards a day) and Export. Passages show
// here and in the peek only (never on Home or in the Journal); the peek hides what's past his place.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { open as pickFolder, save as pickFile } from "@tauri-apps/plugin-dialog";
import { useStore } from "../lib/store";
import { pct as pctOf } from "../components/home/parts";
import { BooksCtx, HCover, useTip } from "../components/home/parts";
import { useHomePrefs } from "../components/home/prefs";
import { byNewest, byReading, chapterGroups, chapterName, fileName, filterNotes, kindOf, notes, notesMeta, NOTE_EXPORTS, type NBook, type Note } from "../lib/notes";
import { KindChips, NCard, NICON, NIco, type CardActs } from "../components/notes/cards";
import { EditKindsSheet, ExportMenu, PeekSheet, ReviewSheet, type ExportItem } from "../components/notes/sheets";
import { useKindList } from "../components/notes/kinds";
import "../styles/home.css";
import "../styles/notes.css";
import { byIdOf } from "../lib/format";

type View = "book" | "all" | "kind";
/** what the page showed last time (the board keeps it while you go elsewhere) */
const last: { view: View; kind: string; book: number | null; q: string } = { view: "book", kind: "all", book: null, q: "" };
let cache: { list: Note[]; books: NBook[] } | null = null;

type Sheet = { t: "peek"; n: Note } | { t: "review" } | { t: "kinds" } | null;

export function NotesPage() {
  const colour = useHomePrefs((p) => p.colour);
  const books = useStore((s) => s.books);
  const open = useStore((s) => s.open);
  const go = useStore((s) => s.go);
  const notesAt = useStore((s) => s.notesAt);
  const kinds = useKindList();
  const byId = byIdOf(books); // round 3 memory fix: one map per library list, not one per visit
  const [data, setData] = useState(cache);
  const [err, setErr] = useState<string | null>(null);
  const [view, setView] = useState<View>(last.view);
  const [kind, setKind] = useState(last.kind);
  const [book, setBook] = useState<number | null>(last.book);
  const [q, setQ] = useState(last.q);
  const [focus, setFocus] = useState<number | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const root = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  useTip(root);
  Object.assign(last, { view, kind, book, q });

  const load = useCallback(() => {
    Promise.all([notes.list(), notes.books()])
      .then(([list, nb]) => {
        cache = { list, books: nb };
        setData(cache);
        setErr(null);
      })
      .catch((e) => setErr(String(e)));
  }, []);
  useEffect(() => {
    load();
    let t = 0;
    const again = () => {
      clearTimeout(t);
      t = window.setTimeout(load, 500);
    };
    const un = [listen("library-changed", again), listen("notes-changed", again)];
    // a book closed: its new highlights and notes are in
    let was = useStore.getState().readingId;
    const unStore = useStore.subscribe((s) => {
      if (was != null && s.readingId == null) again();
      was = s.readingId;
    });
    return () => {
      clearTimeout(t);
      un.forEach((p) => p.then((f) => f()).catch(() => {}));
      unStore();
    };
  }, [load]);

  const list = data?.list ?? [];
  // the books with cards, the one with the latest card first
  const nbooks = useMemo(() => {
    const have = new Set(list.map((n) => n.bookId));
    const nb = (data?.books ?? []).filter((b) => have.has(b.bookId));
    for (const id of have) if (!nb.some((b) => b.bookId === id)) nb.push({ bookId: id, title: byId.get(id)?.title ?? "Untitled", author: byId.get(id)?.author ?? null, count: list.filter((n) => n.bookId === id).length, fraction: byId.get(id)?.fraction ?? null, page: null, pages: null, lastAt: 0 });
    return nb.sort((a, b) => b.lastAt - a.lastAt);
  }, [data, list, byId]);
  const titleOf = useCallback((id: number) => nbooks.find((b) => b.bookId === id)?.title ?? byId.get(id)?.title ?? "Untitled", [nbooks, byId]);
  const titles = useMemo(() => new Map(nbooks.map((b) => [b.bookId, b.title])), [nbooks]);
  const cur = nbooks.find((b) => b.bookId === book) ?? nbooks[0] ?? null;

  // where the page was asked to open: a book, a kind, a #tag, a card (focus), Review
  useEffect(() => {
    if (!notesAt) return;
    if (notesAt.focus != null) {
      const n = list.find((x) => x.id === notesAt.focus);
      if (!n && !data) return; // wait for the cards
      if (n) {
        setView("book");
        setBook(n.bookId);
      }
      setKind("all");
      setQ("");
      setFocus(notesAt.focus);
    } else {
      if (notesAt.kind !== undefined) setKind(notesAt.kind ?? "all");
      if (notesAt.bookId != null) {
        setBook(notesAt.bookId);
        setView("book");
      }
      if (notesAt.tag) setQ(`#${notesAt.tag}`);
      else if (notesAt.kind !== undefined || notesAt.bookId != null) setQ("");
      if (notesAt.kind && notesAt.bookId == null) setView("kind");
    }
    if (notesAt.review) setSheet({ t: "review" });
    useStore.setState({ notesAt: null });
  }, [notesAt, list, data]);
  // the card asked for: scrolled to the middle, ringed until the page changes
  useEffect(() => {
    if (focus == null) return;
    const t = setTimeout(() => root.current?.querySelector(`[data-nid="${focus}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" }), 60);
    return () => clearTimeout(t);
  }, [focus, view, book]);

  const canOpen = useCallback((n: Note) => byId.has(n.bookId), [byId]);
  const acts: CardActs = useMemo(
    () => ({
      peek: (n) => setSheet({ t: "peek", n }),
      open: (n) => byId.has(n.bookId) && open(n.bookId, n.cfi),
      tag: (t) => {
        setQ(`#${t}`);
        setKind("all");
        setFocus(null);
        scroll.current?.scrollTo({ top: 0, behavior: "smooth" });
      },
    }),
    [byId, open],
  );
  const closeSheet = useCallback(() => setSheet(null), []);

  const L = useMemo(() => filterNotes(list, { kind, q, kinds, titles }), [list, kind, q, kinds, titles]);
  const meta = notesMeta(list, nbooks.length);

  const exports: ExportItem[] = NOTE_EXPORTS.map((x) => {
    const bt = cur?.title ?? "This book", n = cur ? list.filter((c) => c.bookId === cur.bookId).length : 0;
    return {
      id: x.id,
      label: x.label(bt),
      sub: x.sub,
      saves: x.saves(bt, n),
      run: async () => {
        if (x.id === "book") {
          if (!cur) return "Pick a book with cards first";
          const path = await pickFile({ title: "Save the notes of this book", defaultPath: `${fileName(bt)}.md`, filters: [{ name: "Markdown", extensions: ["md"] }] });
          if (!path) return null;
          await notes.export({ scope: "book", format: "md", bookId: cur.bookId, path });
          return `Saved ${n} ${n === 1 ? "card" : "cards"} to ${path}`;
        }
        if (x.id === "csv") {
          const path = await pickFile({ title: "Save every card as a spreadsheet", defaultPath: "Katana notes.csv", filters: [{ name: "CSV", extensions: ["csv"] }] });
          if (!path) return null;
          await notes.export({ scope: "all", format: "csv", path });
          return `Saved ${list.length} ${list.length === 1 ? "card" : "cards"} to ${path}`;
        }
        const dir = await pickFolder({ directory: true, title: x.id === "all" ? "A folder for one file per book" : "A folder for one file per kind" });
        if (!dir || Array.isArray(dir)) return null;
        await notes.export({ scope: x.id, format: "md", path: dir });
        return `Saved to ${dir}`;
      },
    };
  });

  const empty = (
    <div className="kn-empty">
      Nothing matches{q ? ` “${q}”` : ""}
      {kind !== "all" ? ` in ${kindOf(kinds, kind).name}` : ""}
      {view === "book" && cur ? ` in ${cur.title}` : ""}.
      <button
        type="button"
        className="kh-bchip"
        onClick={() => {
          setQ("");
          setKind("all");
        }}
      >
        Show every card
      </button>
    </div>
  );
  const card = (n: Note, withBook: boolean) => <NCard key={n.id} n={n} kinds={kinds} book={withBook ? titleOf(n.bookId) : null} focus={focus === n.id} acts={acts} canOpen={canOpen(n)} />;

  let body: React.ReactNode;
  if (!data) body = err ? <div className="kn-none"><b>Notes couldn't load</b><span>{err}</span><button type="button" className="kh-open" onClick={load}>Try again</button></div> : <div className="kh-wait" aria-busy="true" />;
  else if (!list.length)
    body = (
      <section className="kh-card kn-none">
        <b>No cards yet</b>
        <span>Select a passage in a book to keep it, or add a note of your own at a place: it shows up here, sorted by book and chapter.</span>
      </section>
    );
  else if (view === "all") {
    const s = L.slice().sort(byNewest);
    body = s.length ? <div className="kn-grid">{s.map((n) => card(n, true))}</div> : empty;
  } else if (view === "kind") {
    const ids = [...kinds.map((k) => k.id), ...[...new Set(L.map((n) => n.kind))].filter((id) => !kinds.some((k) => k.id === id))];
    const ks = ids.filter((id) => L.some((n) => n.kind === id));
    body = ks.length ? (
      <div className="kn-kinds">
        {ks.map((id) => {
          const k = kindOf(kinds, id), xs = L.filter((n) => n.kind === id).sort(byNewest);
          return (
            <section key={id} className="kn-box" style={{ "--k": k.color } as React.CSSProperties}>
              <div className="kn-boxh">
                <i />
                {k.name}
                <b>{xs.length}</b>
              </div>
              <div className="kn-cards c1">{xs.map((n) => card(n, true))}</div>
            </section>
          );
        })}
      </div>
    ) : (
      empty
    );
  } else {
    const mine = cur ? L.filter((n) => n.bookId === cur.bookId).sort(byReading) : [];
    const all = cur ? list.filter((n) => n.bookId === cur.bookId).length : 0;
    const where = cur ? (cur.page && cur.pages ? `p. ${cur.page} of ${cur.pages}` : cur.fraction != null ? `${pctOf(cur.fraction)}%` : null) : null;
    body = (
      <div className="kn-wrap">
        <section className="kh-card kn-books" aria-label="Books">
          <div className="kh-lab">Books</div>
          {nbooks.map((b) => (
            <button type="button" key={b.bookId} className="kn-bk" aria-pressed={cur?.bookId === b.bookId} onClick={() => { setBook(b.bookId); setFocus(null); }} title={b.title}>
              <HCover id={b.bookId} title={b.title} author={b.author} />
              <span>
                <b>{b.title}</b>
                <small>
                  {b.count} {b.count === 1 ? "card" : "cards"}
                  {b.fraction != null ? ` · ${pctOf(b.fraction)}% read` : ""}
                </small>
              </span>
            </button>
          ))}
          <div className="kn-bnote">A book shows up here once you keep something from it.</div>
        </section>
        <div className="kn-body">
          {cur && (
            <div className="kn-bh">
              <div>
                <div className="kh-lab">In reading order</div>
                <div className="kh-h4">{cur.title}</div>
                <div className="kh-mute kh-13">
                  {cur.author ? `${cur.author} · ` : ""}
                  {all} {all === 1 ? "card" : "cards"}
                  {where ? ` · you're at ${where}` : ""}
                </div>
              </div>
              <button type="button" className="kh-ghost" disabled={!byId.has(cur.bookId)} title={byId.has(cur.bookId) ? undefined : "This book isn't on this PC"} onClick={() => byId.has(cur.bookId) && open(cur.bookId)}>
                Open the book
              </button>
            </div>
          )}
          {mine.length
            ? chapterGroups(mine).map((g, i) => (
                <div key={`${g.chapter}-${i}`} style={{ display: "contents" }}>
                  <div className="kn-ch">
                    <span title={chapterName(g.chapter)}>{chapterName(g.chapter)}</span>
                    <i />
                    <span>
                      {g.notes.length} {g.notes.length === 1 ? "card" : "cards"}
                    </span>
                  </div>
                  <div className="kn-cards">{g.notes.map((n) => card(n, false))}</div>
                </div>
              ))
            : empty}
        </div>
      </div>
    );
  }

  return (
    <BooksCtx.Provider value={byId}>
      <div className="kh" data-col={colour} ref={root}>
        <div className="kh-scroll" ref={scroll}>
          <div className="kh-in">
            <div className="kn-page">
              <div className="kn-head">
                <div>
                  <button type="button" className="kh-back" onClick={() => go("home")}>
                    <NIco d={NICON.back} /> Home
                  </button>
                  <h2 className="kn-pgh">Notes</h2>
                  <div className="kn-meta">
                    <b>{meta.cards}</b> {meta.cards === 1 ? "card" : "cards"} from <b>{meta.books}</b> {meta.books === 1 ? "book" : "books"} · <b>{meta.passages}</b> {meta.passages === 1 ? "passage" : "passages"} kept · <b>{meta.own}</b> in your own words
                  </div>
                </div>
                <div className="kn-tools">
                  <div className="kh-aseg" role="group" aria-label="Show">
                    {(
                      [
                        ["book", "By book"],
                        ["all", "All cards"],
                        ["kind", "By kind"],
                      ] as const
                    ).map(([m, l]) => (
                      <button type="button" key={m} aria-pressed={view === m} onClick={() => { setView(m); setFocus(null); }}>
                        {l}
                      </button>
                    ))}
                  </div>
                  <button type="button" className="kn-tbtn" onClick={() => setSheet({ t: "review" })} title="Three cards a day: keep them or let them go">
                    <NIco d={NICON.review} />
                    Review
                  </button>
                  <ExportMenu items={exports} />
                </div>
              </div>
              <div className="kn-row2">
                <KindChips list={list} kinds={kinds} kind={kind} setKind={(k) => { setKind(k); setFocus(null); }} onEdit={() => setSheet({ t: "kinds" })} />
                <label className="kn-search">
                  <NIco d={NICON.search} w={16} />
                  <input
                    ref={search}
                    type="search"
                    placeholder="Search notes and #tags"
                    aria-label="Search your notes"
                    autoComplete="off"
                    spellCheck={false}
                    value={q}
                    onChange={(e) => { setQ(e.target.value); setFocus(null); }}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        e.preventDefault();
                        if (q) setQ("");
                        else search.current?.blur();
                      }
                    }}
                  />
                  {q && (
                    <button type="button" className="kn-qx" aria-label="Clear the search" title="Clear" onClick={() => { setQ(""); search.current?.focus(); }}>
                      ✕
                    </button>
                  )}
                </label>
              </div>
              {body}
            </div>
          </div>
        </div>
        {sheet?.t === "peek" && <PeekSheet n={sheet.n} title={titleOf(sheet.n.bookId)} canOpen={canOpen(sheet.n)} onOpen={(n) => { setSheet(null); acts.open(n); }} onClose={closeSheet} />}
        {sheet?.t === "review" && <ReviewSheet titleOf={titleOf} canOpen={canOpen} acts={{ ...acts, peek: (n) => setSheet({ t: "peek", n }), tag: (t) => { setSheet(null); acts.tag(t); } }} onClose={closeSheet} onChanged={load} />}
        {sheet?.t === "kinds" && <EditKindsSheet list={list} onClose={closeSheet} onSaved={load} />}
      </div>
    </BooksCtx.Provider>
  );
}
