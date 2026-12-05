// Home, Katana Desk's start page (2026-12-05): the approved board's Dashboard (katana-dashboard.html v5) on the real
// figures from `home_dashboard` (src-tauri/src/home.rs). Three layouts (Overview, Shelf, Stats) and six colours on
// top of the app's own theme, both kept as settings (`home.layout`, `home.colour`). It reloads when the library
// changes, after a book closes, and when the window comes back after a minute or more.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { listen } from "@tauri-apps/api/event";
import { create } from "zustand";
import { api } from "../lib/api";
import { useStore } from "../lib/store";
import { useBackClose } from "../lib/back";
import { useGoal } from "../lib/heat";
import { COLOURS, LAYOUTS, PERIOD_BUTTON, agoShort, fmtInt, greeting, hasPhone, isColour, isLayout, isPc, phoneName, type Colour, type HomeDash, type Layout, type Period } from "../lib/home";
import { BookSheet } from "../components/BookSheet";
import { BooksCtx, Ico, useTip } from "../components/home/parts";
import { Ctx, type HomeActs, type HomeCtx } from "../components/home/ctx";
import { BigNums, Bubbles, Gauge, Kpis, Rail, Split } from "../components/home/figures";
import { Almost, Band2, Hero, OnGo, Recent, Slim, Top5 } from "../components/home/books";
import { Dots, Heat, Pebble, Pills, Sittings, Timeline } from "../components/home/charts";
import { WwCard, WwPage, useWordBooks } from "../components/home/wordweb";
import "../styles/home.css";

// ---------- the layout, colour and period: kept between visits (layout and colour as settings) ----------
type Prefs = { layout: Layout; colour: Colour; per: Period; set: (p: Partial<Pick<Prefs, "layout" | "colour" | "per">>) => void };
export const useHomePrefs = create<Prefs>((set) => ({
  layout: "overview",
  colour: "lime",
  per: "week",
  set: (p) => {
    set(p);
    if (p.layout) api.setSetting("home.layout", p.layout).catch(() => {});
    if (p.colour) api.setSetting("home.colour", p.colour).catch(() => {});
  },
}));
Promise.all([api.getSetting("home.layout").catch(() => null), api.getSetting("home.colour").catch(() => null)]).then(([l, c]) =>
  useHomePrefs.setState({ ...(isLayout(l) ? { layout: l } : {}), ...(isColour(c) ? { colour: c } : {}) }),
);

// ---------- the data: one answer kept between visits, reloaded when something moved ----------
let cache: HomeDash | null = null;
let cacheAt = 0;
function useHome() {
  const [h, setH] = useState<HomeDash | null>(cache);
  const [err, setErr] = useState<string | null>(null);
  const busy = useRef(false);
  const load = useCallback(() => {
    if (busy.current) return;
    busy.current = true;
    api
      .homeDashboard()
      .then((d) => {
        cache = d;
        cacheAt = Date.now();
        setH(d);
        setErr(null);
      })
      .catch((e) => setErr(String(e)))
      .finally(() => (busy.current = false));
  }, []);
  useEffect(() => {
    load();
    let t = 0;
    const un = listen("library-changed", () => {
      clearTimeout(t);
      t = window.setTimeout(load, 800);
    });
    // after a book closes (its time and place have just been saved)
    let was = useStore.getState().readingId;
    const unStore = useStore.subscribe((s) => {
      if (was != null && s.readingId == null) setTimeout(load, 300);
      was = s.readingId;
    });
    // back in the window: at most once a minute
    const focus = () => Date.now() - cacheAt > 60_000 && load();
    window.addEventListener("focus", focus);
    return () => {
      clearTimeout(t);
      un.then((f) => f()).catch(() => {});
      unStore();
      window.removeEventListener("focus", focus);
    };
  }, [load]);
  return { h, err, load };
}

const ROW = (cols: string, ...xs: ReactNode[]) => (
  <div className="kh-row" data-n={xs.length} style={{ gridTemplateColumns: cols }}>
    {xs}
  </div>
);
const STACK = (...xs: ReactNode[]) => <div key="stack" className="kh-row kh-stack">{xs}</div>;

function Body({ layout, ww }: { layout: Layout; ww: (o: { w: number; h: number; R: number; cw: number; chips: number }) => ReactNode }) {
  if (layout === "shelf")
    return (
      <>
        <Band2 />
        <OnGo />
        {ROW("minmax(0,7fr) minmax(0,5fr)", <Recent key="r" />, <Rail key="ra" />)}
        {ROW("minmax(0,5fr) minmax(0,7fr)", <div key="s" className="kh-row kh-stack">{[<Almost key="a" max={2} />, <Pills key="p" />]}</div>, <div key="w">{ww({ w: 600, h: 330, R: 118, cw: 46, chips: 5 })}</div>)}
      </>
    );
  if (layout === "stats")
    return (
      <>
        <Slim />
        <BigNums />
        <Dots minH={250} />
        {ROW("repeat(3,minmax(0,1fr))", <Heat key="h" short sum aspect={1.12} />, <Top5 key="t" />, <Pills key="p" sum height={180} />)}
        {ROW("minmax(0,7fr) minmax(0,5fr)", <Timeline key="tl" />, <Pebble key="pb" />)}
        {ROW("minmax(0,7fr) minmax(0,5fr)", <div key="w">{ww({ w: 560, h: 300, R: 108, cw: 42, chips: 4 })}</div>, STACK(<Bubbles key="b" />, <Split key="s" />))}
      </>
    );
  return (
    <>
      <Kpis />
      {ROW("minmax(0,7fr) minmax(0,5fr)", <Hero key="h" />, STACK(<Gauge key="g" />, <Split key="s" />))}
      {ROW("minmax(0,8fr) minmax(0,4fr)", <Dots key="d" />, <Top5 key="t" />)}
      {ROW("minmax(0,6fr) minmax(0,6fr)", <Heat key="h" sum aspect={1.38} />, <div key="w">{ww({ w: 480, h: 300, R: 104, cw: 40, chips: 3 })}</div>)}
      {ROW("minmax(0,1fr) minmax(0,1fr) minmax(0,1.45fr)", <Pills key="p" />, <Sittings key="s" list={3} />, <Pebble key="pb" />)}
    </>
  );
}

function Palette() {
  const colour = useHomePrefs((p) => p.colour);
  const set = useHomePrefs((p) => p.set);
  const [open, setOpen] = useState(false);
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
  return (
    <div className="kh-palbox" ref={box}>
      <button type="button" className="kh-pal" aria-label={`Colour: ${COLOURS[colour][0]}`} aria-expanded={open} title="Colour" onClick={() => setOpen((o) => !o)}>
        <i />
      </button>
      {open && (
        <div className="kh-palpop" role="dialog" aria-label="Colour">
          <div className="kh-lab">Colour</div>
          <div className="kh-swg">
            {(Object.keys(COLOURS) as Colour[]).map((k) => (
              <button type="button" key={k} className="kh-swb" data-sw={k} aria-pressed={colour === k} aria-label={`${COLOURS[k][0]} colour`} title={COLOURS[k][0]} onClick={() => set({ colour: k })}>
                <i />
                {COLOURS[k][0]}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Top({ h, libName, phone }: { h: HomeDash | null; libName: string; phone: string | null }) {
  const { layout, per, set } = useHomePrefs();
  const now = h?.at || Date.now();
  // when the phone was last read on: the latest book a device sent
  const lastPhone = useMemo(() => {
    if (!h) return null;
    const ts = [h.continue, ...h.reading, ...h.recent].filter((b) => b && !isPc(b.lastDevice)).map((b) => (b === h.continue ? h.continue?.lastAt ?? b!.openedAt : b!.openedAt) ?? 0);
    return ts.length ? Math.max(...ts) : null;
  }, [h]);
  return (
    <div className="kh-top">
      <div className="kh-hello">
        <h2>{greeting(new Date().getHours())}</h2>
        <div className="kh-meta">
          {h ? (
            <>
              <b>{fmtInt(h.library.books)}</b> {h.library.books === 1 ? "book" : "books"} in {libName} · <b>{h.reading.length}</b> on the go
              {phone && lastPhone ? <> · read on your {phone} {agoShort(lastPhone, now)}</> : null}
            </>
          ) : (
            <>Your reading at a glance</>
          )}
        </div>
      </div>
      <div className="kh-tools">
        <div className="kh-aseg" role="group" aria-label="Period">
          {(["week", "month", "year"] as const).map((k) => (
            <button type="button" key={k} aria-pressed={per === k} onClick={() => set({ per: k })}>{PERIOD_BUTTON[k]}</button>
          ))}
        </div>
        <div className="kh-lay" role="group" aria-label="Home layout">
          {(Object.keys(LAYOUTS) as Layout[]).map((k) => (
            <button type="button" key={k} aria-pressed={layout === k} title={`${LAYOUTS[k].n}: ${LAYOUTS[k].s}`} aria-label={`${LAYOUTS[k].n} layout`} onClick={() => set({ layout: k })}>
              <Ico k={k} />
              <span>{LAYOUTS[k].n}</span>
            </button>
          ))}
        </div>
        <Palette />
      </div>
    </div>
  );
}

export function HomePage() {
  const { h, err, load } = useHome();
  const { layout, colour, per } = useHomePrefs();
  const books = useStore((s) => s.books);
  const folders = useStore((s) => s.folders);
  const sheetOpen = useStore((s) => s.sheetOpen);
  const selectedId = useStore((s) => s.selectedId);
  const select = useStore((s) => s.select);
  const open = useStore((s) => s.open);
  const goJournalDay = useStore((s) => s.goJournalDay);
  const go = useStore((s) => s.go);
  const goSettings = useStore((s) => s.goSettings);
  const goal = useGoal((g) => g.goal);
  const setGoal = useGoal((g) => g.setGoal);
  const byId = useMemo(() => new Map(books.map((b) => [b.id, b])), [books]);
  const selected = sheetOpen && selectedId != null ? byId.get(selectedId) ?? null : null;

  // the word web: its page, the book in the middle, the word picked
  const [web, setWeb] = useState(false);
  const [wwCur, setWwCur] = useState<number | null>(null);
  const [wwSel, setWwSel] = useState<number | null>(null);
  const [tick, setTick] = useState(0);
  const ww = useWordBooks(h?.continue?.bookId ?? null, tick);
  useEffect(() => setTick((t) => t + 1), [h]);
  const closeWeb = useCallback(() => setWeb(false), []);
  useBackClose("home-wordweb", web, closeWeb);

  const root = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  useTip(root);

  const acts: HomeActs = useMemo(
    () => ({
      sheet: (id) => select(id, true),
      open: (id, at = null) => open(id, at),
      day: (d) => goJournalDay(d),
      go,
      settings: goSettings,
      web: (bookId, wordId) => {
        if (bookId != null) setWwCur(bookId);
        setWwSel(wordId ?? null);
        setWeb(true);
        scroll.current?.scrollTo({ top: 0 });
      },
    }),
    [select, open, goJournalDay, go, goSettings],
  );
  const libName = h?.libraryPath ?? (folders.length === 1 ? folders[0].path : "your library");
  const phone = h ? phoneName(h) : null;
  const ctx: HomeCtx | null = h
    ? { h, per, goal, setGoal, phone: phone ?? "phone", hasPhone: hasPhone(h), libName, ck: `${layout}-${per}`, acts }
    : null;
  const wwRender = (o: { w: number; h: number; R: number; cw: number; chips: number }) => <WwCard books={ww.books} cur={wwCur ?? ww.books[0]?.bookId ?? null} setCur={setWwCur} {...o} />;

  return (
    <BooksCtx.Provider value={byId}>
      <div className="kh" data-col={colour} ref={root}>
        <div className={`kh-scroll ${selected ? "with-sheet" : ""}`} ref={scroll}>
          <div className="kh-in" data-layout={layout}>
            {ctx ? (
              <Ctx.Provider value={ctx}>
                {web ? (
                  <WwPage books={ww.books} cur={wwCur ?? ww.books[0]?.bookId ?? null} setCur={setWwCur} sel={wwSel} setSel={setWwSel} onClose={closeWeb} reload={ww.reload} />
                ) : (
                  <>
                    <Top h={h} libName={libName} phone={phone} />
                    <Body layout={layout} ww={wwRender} />
                  </>
                )}
              </Ctx.Provider>
            ) : (
              <>
                <Top h={null} libName={libName} phone={null} />
                {err ? (
                  <section className="kh-card kh-empty">
                    <b>Home couldn't load</b>
                    <span className="kh-mute">{err}</span>
                    <button type="button" className="kh-open" onClick={load}>Try again</button>
                  </section>
                ) : (
                  <div className="kh-wait" aria-busy="true" />
                )}
              </>
            )}
          </div>
        </div>
        {selected && <BookSheet book={selected} />}
      </div>
    </BooksCtx.Provider>
  );
}
