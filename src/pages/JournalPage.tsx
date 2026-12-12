// The Journal (round 3, 2026-12-05), the approved board's journalPage (katana-dashboard.html): Days (the last four
// weeks as a calendar, Review's three cards, and a page for the day picked: its sittings, books, the notes he wrote
// and the words he looked up), Stats (Home's cards on a period, with What you kept and the pie) and Books (a table
// that sorts by any column). Export: the days as Markdown, every sitting as CSV, the notes a file per book.
// No passage shows here: a day's cards show his own words, and "In the book" opens the peek (lib/journal.ts).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { listen } from "@tauri-apps/api/event";
import { open as pickFolder, save as pickFile } from "@tauri-apps/plugin-dialog";
import { useStore } from "../lib/store";
import { useGoal } from "../lib/heat";
import { addDays, agoShort, chapterTag, clock, dayKey, fmtInt, hasPhone, hm, phoneName, sitBar, SIT_AXIS, type Period, type Sitting } from "../lib/home";
import { calendar, dayHead, daysToCover, devicesLabel, dotSize, journal, journalMeta, JOURNAL_EXPORTS, nextSort, sortRows, spanLabel, SORT_COLS, todayKey, type JDay, type JRow, type SortKey } from "../lib/journal";
import { kindOf, notes, type Note } from "../lib/notes";
import { words as wordsApi, type Word } from "../lib/words";
import { wordState, STATE_NAME, type WordState } from "../lib/graphview";
import { BooksCtx, Card, Go, HCover, Head, pct, useBook, useTip } from "../components/home/parts";
import { useHomePrefs } from "../components/home/prefs";
import { Ctx, type HomeActs, type HomeCtx } from "../components/home/ctx";
import { BigNums, Split } from "../components/home/figures";
import { Top5 } from "../components/home/books";
import { Dots, Heat, Pebble, Pills, Timeline } from "../components/home/charts";
import { NICON, NIco, NMini, type CardActs } from "../components/notes/cards";
import { ExportMenu, PeekSheet, type ExportItem } from "../components/notes/sheets";
import { useKindList } from "../components/notes/kinds";
import { useHome } from "./HomePage";
import "../styles/home.css";
import "../styles/notes.css";
import "../styles/journal.css";
import { byIdOf } from "../lib/format";

type Tab = "days" | "stats" | "books";
const PERIODS: [Period, string][] = [
  ["week", "Week"],
  ["month", "Month"],
  ["year", "Year"],
];
const WD2 = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const ST: Record<WordState, string> = { new: "var(--kh-s-new)", learning: "var(--kh-s-ing)", learned: "var(--kh-s-ed)" };

/** what the page showed last time (kept while he goes elsewhere) */
const last: { tab: Tab; sort: { key: SortKey; dir: 1 | -1 } } = { tab: "days", sort: { key: "seconds", dir: -1 } };
let cacheDays: JDay[] | null = null;
let cacheNotes: Note[] | null = null;
let cacheWords: Word[] | null = null;

const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many);
const ROW = (cols: string, ...xs: ReactNode[]) => (
  <div className="kh-row" data-n={xs.length} style={{ gridTemplateColumns: cols }}>
    {xs}
  </div>
);

export function JournalPage() {
  const colour = useHomePrefs((p) => p.colour);
  const per = useHomePrefs((p) => p.per);
  const setPrefs = useHomePrefs((p) => p.set);
  const books = useStore((s) => s.books);
  const journalDay = useStore((s) => s.journalDay);
  const go = useStore((s) => s.go);
  const goNotes = useStore((s) => s.goNotes);
  const goSettings = useStore((s) => s.goSettings);
  const showBook = useStore((s) => s.showBook);
  const open = useStore((s) => s.open);
  const goal = useGoal((g) => g.goal);
  const setGoal = useGoal((g) => g.setGoal);
  const kinds = useKindList();
  const byId = byIdOf(books); // round 3 memory fix: one map per library list, not one per visit
  const { h } = useHome();

  const [tab, setTab] = useState<Tab>(journalDay ? "days" : last.tab);
  const [sort, setSort] = useState(last.sort);
  const today = todayKey();
  const [sel, setSel] = useState<string>(journalDay ?? today);
  // a day asked for from Home, the sidebar's calendar or a card: the Days tab at that day
  useEffect(() => {
    if (!journalDay) return;
    setSel(journalDay);
    setTab("days");
  }, [journalDay]);
  Object.assign(last, { tab, sort });

  const [days, setDays] = useState<JDay[] | null>(cacheDays);
  const [rows, setRows] = useState<JRow[] | null>(null);
  const [list, setList] = useState<Note[] | null>(cacheNotes);
  const [wlist, setWlist] = useState<Word[] | null>(cacheWords);
  const [queue, setQueue] = useState<Note[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [peek, setPeek] = useState<Note | null>(null);
  const root = useRef<HTMLDivElement>(null);
  useTip(root);

  const need = daysToCover(today, sel);
  const loadDays = useCallback(() => {
    journal
      .days(need)
      .then((d) => {
        cacheDays = d;
        setDays(d);
        setErr(null);
      })
      .catch((e) => setErr(String(e)));
  }, [need]);
  const loadRest = useCallback(() => {
    notes.list().then((l) => setList((cacheNotes = l))).catch(() => setList((x) => x ?? []));
    wordsApi.list(null).then((w) => setWlist((cacheWords = w))).catch(() => setWlist((x) => x ?? []));
    notes.reviewQueue(3).then(setQueue).catch(() => setQueue([]));
  }, []);
  const loadRows = useCallback(() => {
    journal.books(per).then(setRows).catch((e) => setErr(String(e)));
  }, [per]);
  useEffect(loadDays, [loadDays]);
  useEffect(loadRest, [loadRest]);
  useEffect(() => {
    if (tab === "books") loadRows();
  }, [tab, loadRows]);
  // a reading tick, a sync, a note or a word: the numbers move
  useEffect(() => {
    let t = 0;
    const again = () => {
      clearTimeout(t);
      t = window.setTimeout(() => {
        loadDays();
        loadRest();
        if (last.tab === "books") loadRows();
      }, 600);
    };
    const un = [listen("library-changed", again), listen("notes-changed", again), listen("peer-sync", again)];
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
  }, [loadDays, loadRest, loadRows]);

  const noteById = useMemo(() => new Map((list ?? []).map((n) => [n.id, n])), [list]);
  const wordByText = useMemo(() => new Map((wlist ?? []).map((w) => [w.word.toLowerCase(), w])), [wlist]);
  const titleOf = useCallback((id: number) => byId.get(id)?.title ?? "A book not on this PC", [byId]);
  const cardActs: CardActs = useMemo(
    () => ({
      peek: (n) => setPeek(n),
      open: (n) => byId.has(n.bookId) && open(n.bookId, n.cfi),
      tag: (t) => goNotes({ tag: t }),
    }),
    [byId, open, goNotes],
  );
  const closePeek = useCallback(() => setPeek(null), []);

  const cells = useMemo(() => calendar(today, days ?? []), [today, days]);
  const meta = journalMeta(days ?? [], today, cells);
  const nNotes = list?.length ?? 0;
  const nWords = wlist?.length ?? 0;

  // Home's cards on the Stats tab read the dashboard: the same context Home gives them
  const homeActs: HomeActs = useMemo(
    () => ({
      sheet: (id) => showBook(id),
      open: (id, at = null) => open(id, at),
      day: (d) => {
        setSel(d);
        setTab("days");
        root.current?.querySelector(".kh-scroll")?.scrollTo({ top: 0, behavior: "smooth" });
      },
      go,
      settings: goSettings,
      web: () => go("words"),
    }),
    [showBook, open, go, goSettings],
  );
  const ctx: HomeCtx | null = h
    ? { h, per, goal, setGoal, phone: phoneName(h) ?? "phone", hasPhone: hasPhone(h), libName: h.libraryPath ?? "your library", ck: `journal-${per}`, acts: homeActs }
    : null;
  const phone = h ? phoneName(h) ?? "phone" : "phone";

  const stamp = dayKey(new Date());
  const exports: ExportItem[] = JOURNAL_EXPORTS.map((x) => ({
    id: x.id,
    label: x.label,
    sub: x.sub,
    saves: x.saves,
    run: async () => {
      if (x.id === "notes") {
        const dir = await pickFolder({ directory: true, title: "A folder for one file per book" });
        if (!dir || Array.isArray(dir)) return null;
        await notes.export({ scope: "all", format: "md", path: dir });
        return `Saved to ${dir}`;
      }
      const md = x.id === "md";
      const path = await pickFile({
        title: md ? "Save the last four weeks" : "Save every sitting as a spreadsheet",
        defaultPath: md ? `Katana journal ${stamp}.md` : `Katana sittings ${stamp}.csv`,
        filters: [md ? { name: "Markdown", extensions: ["md"] } : { name: "CSV", extensions: ["csv"] }],
      });
      if (!path) return null;
      await journal.export(md ? "md" : "csv", path, 28);
      return `Saved to ${path}`;
    },
  }));

  let body: ReactNode;
  if (tab === "stats") {
    body = ctx ? (
      <Ctx.Provider value={ctx}>
        <BigNums />
        <Dots minH={200} />
        {ROW("repeat(3,minmax(0,1fr))", <Heat key="h" short sum aspect={1.12} />, <Top5 key="t" />, <Pills key="p" sum height={180} />)}
        {ROW("minmax(0,7fr) minmax(0,5fr)", <Timeline key="tl" />, <Split key="s" />)}
        {ROW("minmax(0,1fr) minmax(0,1fr)", <KeptStats key="k" list={list} wlist={wlist} />, <Pebble key="pb" />)}
      </Ctx.Provider>
    ) : (
      <div className="kh-wait" aria-busy="true" />
    );
  } else if (tab === "books") {
    body = <BooksTable rows={rows} per={per} sort={sort} setSort={setSort} onBook={(id) => byId.has(id) && showBook(id)} has={(id) => byId.has(id)} />;
  } else {
    const d = (days ?? []).find((x) => x.day === sel) ?? null;
    body = (
      <div className="kj-wrap">
        <div className="kj-left">
          <Card>
            <div className="kh-ch">
              <div>
                <div className="kh-lab">Last four weeks</div>
                <div className="kh-h4">{spanLabel(cells)}</div>
              </div>
              <span className="kh-legend">
                <span>
                  <i className="kj-lg" /> time read
                </span>
              </span>
            </div>
            <Cal cells={cells} days={days ?? []} sel={sel} setSel={setSel} kinds={kinds} noteById={noteById} />
            <div className="kh-small3">
              <div>
                <b>
                  {meta.read} of {meta.past}
                </b>
                <span>days read</span>
              </div>
              <div>
                <b>{hm(meta.inAll)}</b>
                <span>read in all</span>
              </div>
              <div>
                <b>
                  {h?.streak.days ?? meta.streak} {plural(h?.streak.days ?? meta.streak, "day")}
                </b>
                <span>streak · best {Math.max(h?.streak.best ?? 0, h?.streak.days ?? meta.streak)}</span>
              </div>
            </div>
          </Card>
          <ReviewCard queue={queue} kinds={kinds} titleOf={titleOf} goNotes={goNotes} />
        </div>
        <DayPage
          day={sel}
          d={d}
          loading={!days}
          today={today}
          phone={phone}
          kinds={kinds}
          notesOf={(ids, kept) => {
            const out: Note[] = [];
            for (const id of ids) {
              const n = noteById.get(id);
              if (n) out.push(n);
            }
            // a card the list doesn't have yet (it was just made): its own words from the day's answer
            for (const k of kept) if (!out.some((n) => n.id === k.id)) out.push({ id: k.id, uuid: "", bookId: k.bookId, kind: k.kind, tags: [], text: "", note: k.text, chapter: k.chapter, page: null, fraction: null, cfi: null, createdAt: 0, updatedAt: 0, reviewAt: null, reviewOut: false });
            return out.sort((a, b) => a.createdAt - b.createdAt);
          }}
          titleOf={titleOf}
          canOpen={(n) => byId.has(n.bookId)}
          acts={cardActs}
          wordByText={wordByText}
          onBook={(id) => showBook(id)}
          onWords={() => go("words")}
        />
      </div>
    );
  }

  return (
    <BooksCtx.Provider value={byId}>
      <div className="kh" data-col={colour} ref={root}>
        <div className="kh-scroll">
          <div className="kh-in">
            <div className="kj-page">
              <div className="kn-head">
                <div>
                  <button type="button" className="kh-back" onClick={() => go("home")}>
                    <NIco d={NICON.back} /> Home
                  </button>
                  <h2 className="kn-pgh">Journal</h2>
                  <div className="kn-meta">
                    <b>{meta.read}</b> of the last {meta.past} days read · <b>{nNotes}</b> {plural(nNotes, "note")} · <b>{nWords}</b> {plural(nWords, "word")}
                  </div>
                </div>
                <div className="kn-tools">
                  {tab !== "days" && (
                    <div className="kh-aseg" role="group" aria-label="Period">
                      {PERIODS.map(([k, l]) => (
                        <button type="button" key={k} aria-pressed={per === k} onClick={() => setPrefs({ per: k })}>
                          {l}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="kh-aseg" role="group" aria-label="Journal">
                    {(
                      [
                        ["days", "Days"],
                        ["stats", "Stats"],
                        ["books", "Books"],
                      ] as const
                    ).map(([k, l]) => (
                      <button type="button" key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>
                        {l}
                      </button>
                    ))}
                  </div>
                  <ExportMenu items={exports} />
                </div>
              </div>
              {err && !days ? (
                <section className="kh-card kn-none">
                  <b>The Journal couldn't load</b>
                  <span>{err}</span>
                  <button type="button" className="kh-open" onClick={loadDays}>
                    Try again
                  </button>
                </section>
              ) : (
                body
              )}
            </div>
          </div>
        </div>
        {peek && <PeekSheet n={peek} title={titleOf(peek.bookId)} canOpen={byId.has(peek.bookId)} onOpen={(n) => { setPeek(null); cardActs.open(n); }} onClose={closePeek} />}
      </div>
    </BooksCtx.Provider>
  );
}

// ---------- Days: the calendar ----------

function Cal({ cells, days, sel, setSel, kinds, noteById }: { cells: ReturnType<typeof calendar>; days: JDay[]; sel: string; setSel: (d: string) => void; kinds: ReturnType<typeof useKindList>; noteById: Map<number, Note> }) {
  const most = Math.max(0, ...cells.map((c) => c.secs));
  const byDay = useMemo(() => new Map(days.map((d) => [d.day, d])), [days]);
  return (
    <div className="kj-cal">
      {WD2.map((w) => (
        <span key={w} className="kj-wd">
          {w}
        </span>
      ))}
      {cells.map((c) => {
        if (c.future)
          return (
            <span key={c.day} className="kj-c fut" data-tip={`${dayHead(c.day).date} · not yet`}>
              <span>{c.date}</span>
              <span className="kj-o" />
            </span>
          );
        const d = byDay.get(c.day);
        const ks = (d?.kept.length ? d.kept.map((k) => k.kind) : (d?.notes ?? []).map((id) => noteById.get(id)?.kind ?? "hl")).slice(0, 3);
        const n = d ? Math.max(d.kept.length, d.notes.length) : 0;
        const tip = `${dayHead(c.day).weekday.slice(0, 3)} ${dayHead(c.day).date} · ${c.secs ? hm(c.secs) : "not read"}${n ? ` · ${n} kept` : ""}`;
        const s = dotSize(c.secs, most, 24);
        return (
          <button type="button" key={c.day} className={`kj-c${c.today ? " today" : ""}`} aria-pressed={sel === c.day} data-tip={tip} aria-label={tip} onClick={() => setSel(c.day)}>
            <span>{c.date}</span>
            <span className="kj-o">{s ? <i style={{ width: s, height: s }} /> : <i className="nil" />}</span>
            {ks.length > 0 && (
              <b className="kj-n">
                {ks.map((k, i) => (
                  <i key={i} style={{ background: kindOf(kinds, k).color }} />
                ))}
              </b>
            )}
          </button>
        );
      })}
    </div>
  );
}

// ---------- Days: Review's three cards (his own words only) ----------

function ReviewCard({ queue, kinds, titleOf, goNotes }: { queue: Note[] | null; kinds: ReturnType<typeof useKindList>; titleOf: (id: number) => string; goNotes: ReturnType<typeof useStore.getState>["goNotes"] }) {
  const q = queue ?? [];
  return (
    <Card className="kj-rv">
      <Head lab="Review" title={queue == null ? "…" : q.length ? `${q.length} ${plural(q.length, "card")} for today` : "Nothing waiting today"}>
        <Go to="Notes" onClick={() => goNotes()} />
      </Head>
      {q.length > 0 ? (
        <>
          <div className="kh-klist">
            {q.map((n) => {
              const k = kindOf(kinds, n.kind), ch = chapterTag(n.chapter);
              const sub = [k.name, ch, titleOf(n.bookId)].filter(Boolean).join(" · ");
              return (
                <button type="button" key={n.id} className="kh-krow" title={sub} onClick={() => goNotes({ focus: n.id })}>
                  <i style={{ background: k.color }} />
                  <span>
                    <b>{n.note || `A passage you kept${ch ? ` in ${ch}` : ""}`}</b>
                    <small>{sub}</small>
                  </span>
                </button>
              );
            })}
          </div>
          <button type="button" className="kh-open kj-rvgo" onClick={() => goNotes({ review: true })}>
            Start review
          </button>
        </>
      ) : (
        queue != null && <div className="kh-mute kj-rvnone">Kept cards come back a month after you keep them; new ones show up here as you make them.</div>
      )}
    </Card>
  );
}

// ---------- Days: the day's page ----------

function DayCode({ S, phone, titleOf }: { S: Sitting[]; phone: string; titleOf: (id: number | null) => string }) {
  return (
    <div className="kh-code kj-code">
      {Array.from({ length: 11 }, (_, i) => (
        <i key={`l${i}`} className="kh-gl" style={{ left: `${((i + 1) * 100) / 12}%` }} />
      ))}
      {S.map((s, i) => {
        const { left, width } = sitBar(s[0], s[1]);
        return <i key={i} style={{ left: `${left}%`, width: `${width}%`, background: s[2] === "pc" ? "var(--kh-pc)" : "var(--kh-ph)" }} data-tip={`${clock(s[0])}–${clock(s[1])} · ${titleOf(s[3])} · ${s[2] === "pc" ? "PC" : phone}`} />;
      })}
    </div>
  );
}

function DayBookRow({ b, phone, onBook }: { b: JDay["books"][number]; phone: string; onBook: (id: number) => void }) {
  const book = useBook(b.bookId);
  const title = book?.title ?? b.title ?? "A book not on this PC";
  const inner = (
    <>
      <HCover id={book ? b.bookId : null} title={title} author={book?.author ?? null} />
      <span>
        <b title={title}>{title}</b>
        <small>
          {b.devices.map((d) => (
            <i key={d} className="kj-dot" style={{ background: d === "pc" ? "var(--kh-pc)" : "var(--kh-ph)" }} />
          ))}
          {devicesLabel(b.devices, phone)}
          {!book ? " · not on this PC" : ""}
        </small>
      </span>
      <span className="kj-m">
        {hm(b.seconds)}
        <br />≈ {fmtInt(b.pages)} {plural(b.pages, "page")}
      </span>
    </>
  );
  return book ? (
    <button type="button" className="kj-bk" onClick={() => onBook(book.id)} aria-label={`${title}: the book's page`}>
      {inner}
    </button>
  ) : (
    <div className="kj-bk off">{inner}</div>
  );
}

function DayPage(p: {
  day: string;
  d: JDay | null;
  loading: boolean;
  today: string;
  phone: string;
  kinds: ReturnType<typeof useKindList>;
  notesOf: (ids: number[], kept: JDay["kept"]) => Note[];
  titleOf: (id: number) => string;
  canOpen: (n: Note) => boolean;
  acts: CardActs;
  wordByText: Map<string, Word>;
  onBook: (id: number) => void;
  onWords: () => void;
}) {
  const { day, d, today, phone } = p;
  const head = dayHead(day);
  const lab = `${day === today ? "Today · " : day === addDays(today, -1) ? "Yesterday · " : ""}${head.weekday}`;
  const S = d?.sittings ?? [];
  const kept = d ? p.notesOf(d.notes, d.kept) : [];
  const ws = d?.words ?? [];
  const fig = (v: string, l: string) => (
    <div>
      <b>{v}</b>
      <span>{l}</span>
    </div>
  );
  const titleOfS = (id: number | null) => (id == null ? "a book that's only on your phone" : p.titleOf(id));
  return (
    <Card className="kj-ent">
      <div className="kj-eh">
        <div>
          <div className="kh-lab">{lab}</div>
          <div className="kj-dh">{head.date}</div>
        </div>
        {d && d.seconds > 0 && (
          <div className="kj-fig">
            {fig(hm(d.seconds), "read")}
            {fig(String(S.length), plural(S.length, "sitting"))}
            {fig(`≈ ${fmtInt(d.pages)}`, plural(d.pages, "page"))}
          </div>
        )}
      </div>
      {p.loading ? (
        <div className="kh-wait" aria-busy="true" />
      ) : !d || d.seconds <= 0 ? (
        <div className="kj-nil">{day === today ? "Nothing read yet today. Each sitting shows here, PC and phone." : "No reading this day."}</div>
      ) : (
        <>
          <DayCode S={S} phone={phone} titleOf={titleOfS} />
          <div className="kh-axis">
            {SIT_AXIS.map((a, i) => (
              <span key={i}>{a}</span>
            ))}
          </div>
          <div className="kh-lab kj-l">Books</div>
          <div className="kj-books">
            {d.books.map((b) => (
              <DayBookRow key={b.bookId ?? `t:${b.title}`} b={b} phone={phone} onBook={p.onBook} />
            ))}
          </div>
        </>
      )}
      {kept.length > 0 && (
        <>
          <div className="kh-lab kj-l">Kept · {kept.length}</div>
          <div className="kj-notes">
            {kept.map((n) => (
              <NMini key={n.id} n={n} kinds={p.kinds} title={p.titleOf(n.bookId)} acts={p.acts} canOpen={p.canOpen(n)} />
            ))}
          </div>
        </>
      )}
      {ws.length > 0 && (
        <>
          <div className="kh-lab kj-l">Words looked up · {ws.length}</div>
          <div className="kj-words">
            {ws.map((w, i) => {
              const saved = p.wordByText.get(w.word.toLowerCase());
              const st = saved ? wordState(saved) : null;
              const tip = [w.word, w.meaning, st ? STATE_NAME[st] : null].filter(Boolean).join(" · ");
              return (
                <button type="button" key={`${w.word}-${i}`} className="kj-wchip" data-tip={tip} aria-label={`${w.word}: open My words`} onClick={p.onWords}>
                  <i style={{ background: st ? ST[st] : "var(--kh-mute)" }} />
                  {w.word}
                </button>
              );
            })}
          </div>
        </>
      )}
    </Card>
  );
}

// ---------- Stats: what he kept, by kind, and his words by where he is with them ----------

const STACK_TILT = [-4, 3, -2, 5];
const MAX_DOTS = 96;
function KeptStats({ list, wlist }: { list: Note[] | null; wlist: Word[] | null }) {
  const kinds = useKindList();
  const goNotes = useStore((s) => s.goNotes);
  const go = useStore((s) => s.go);
  const L = list ?? [], W = wlist ?? [];
  const ids = [...kinds.map((k) => k.id), ...[...new Set(L.map((n) => n.kind))].filter((id) => !kinds.some((k) => k.id === id))];
  const ks = ids.map((id) => [id, L.filter((n) => n.kind === id).length] as const).filter(([, c]) => c > 0);
  const order: WordState[] = ["new", "learning", "learned"];
  const dots = order.flatMap((s) => W.filter((w) => wordState(w) === s));
  const c = (s: WordState) => W.filter((w) => wordState(w) === s).length;
  return (
    <Card className="kh-fill kh-spread">
      <Head lab="What you kept" title={`${fmtInt(L.length)} ${plural(L.length, "card")} · ${fmtInt(W.length)} ${plural(W.length, "word")}`}>
        <Go to="Notes" onClick={() => goNotes()} />
      </Head>
      {ks.length ? (
        <div className="kj-kbox">
          {ks.map(([id, n]) => {
            const k = kindOf(kinds, id);
            const tip = `${fmtInt(n)} ${n === 1 ? k.name.toLowerCase() : `${k.name.toLowerCase()}s`}: open them in Notes`;
            return (
              <button type="button" key={id} className="kj-kst" style={{ "--k": k.color } as React.CSSProperties} data-tip={tip} aria-label={tip} onClick={() => goNotes({ kind: id })}>
                <span className="kj-stk">
                  {Array.from({ length: Math.min(n, 4) }, (_, i) => (
                    <i key={i} style={{ bottom: i * 9, transform: `rotate(${STACK_TILT[i % 4]}deg)` }} />
                  ))}
                </span>
                <b>{fmtInt(n)}</b>
                <small title={k.name}>{k.name}</small>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="kh-mute kj-knone">Keep a passage or write a note in a book and it shows here, by kind.</div>
      )}
      <div className="kh-lab kj-wl">Words, by where you are with them</div>
      {W.length ? (
        <div className="kj-wdots">
          {dots.slice(0, MAX_DOTS).map((w) => {
            const st = wordState(w);
            return <button type="button" key={w.id} style={{ background: ST[st] }} data-tip={`${w.word} · ${STATE_NAME[st]}`} aria-label={`${w.word}: open My words`} onClick={() => go("words")} />;
          })}
          {dots.length > MAX_DOTS && (
            <button type="button" className="kj-more" onClick={() => go("words")} title="Every word in My words">
              +{fmtInt(dots.length - MAX_DOTS)}
            </button>
          )}
        </div>
      ) : (
        <div className="kh-mute kj-knone">Words you look up while reading show here.</div>
      )}
      <div className="kh-small3">
        <div>
          <b>{fmtInt(c("new"))}</b>
          <span>New</span>
        </div>
        <div>
          <b>{fmtInt(c("learning"))}</b>
          <span>Learning</span>
        </div>
        <div>
          <b>{fmtInt(c("learned"))}</b>
          <span>Learned</span>
        </div>
      </div>
    </Card>
  );
}

// ---------- Books: the table ----------

function BooksTable({ rows, per, sort, setSort, onBook, has }: { rows: JRow[] | null; per: Period; sort: { key: SortKey; dir: 1 | -1 }; setSort: (s: { key: SortKey; dir: 1 | -1 }) => void; onBook: (id: number) => void; has: (id: number) => boolean }) {
  const now = Date.now();
  const sorted = useMemo(() => (rows ? sortRows(rows, sort.key, sort.dir) : []), [rows, sort]);
  const dash = (v: number) => (v ? fmtInt(v) : <span className="kh-mute">–</span>);
  if (!rows) return <div className="kh-wait" aria-busy="true" />;
  const name = per === "week" ? "this week" : per === "month" ? "this month" : "this year";
  return (
    <section className="kh-card kj-table">
      <div className="kj-tr kj-th">
        {SORT_COLS.map(([k, l]) => (
          <button type="button" key={k} aria-sort={sort.key === k ? (sort.dir > 0 ? "ascending" : "descending") : undefined} title={`Sort by ${l.toLowerCase()}`} onClick={() => setSort(nextSort(sort, k))}>
            {l}
            {sort.key === k ? (sort.dir > 0 ? " ↑" : " ↓") : ""}
          </button>
        ))}
      </div>
      {sorted.length ? (
        sorted.map((r) => {
          const here = has(r.bookId), p = r.fraction == null ? null : pct(r.fraction);
          const cells = (
            <>
              <span className="kj-tb" title={r.title}>
                <HCover id={here ? r.bookId : null} title={r.title} author={r.author} />
                <b>{r.title}</b>
              </span>
              <span>{hm(r.seconds)}</span>
              <span>{fmtInt(r.pages)}</span>
              <span>{fmtInt(r.sittings)}</span>
              <span>{dash(r.notes)}</span>
              <span>{dash(r.words)}</span>
              <span>{agoShort(r.lastAt || null, now) || <span className="kh-mute">–</span>}</span>
              <span className="kj-tp">
                {p == null ? (
                  <span className="kh-mute">–</span>
                ) : (
                  <>
                    <i className="kj-prog">
                      <b style={{ width: `${p}%` }} />
                    </i>
                    <span>{p}%</span>
                  </>
                )}
              </span>
            </>
          );
          return here ? (
            <button type="button" key={r.bookId} className="kj-tr" aria-label={`${r.title}: the book's page`} onClick={() => onBook(r.bookId)}>
              {cells}
            </button>
          ) : (
            <div key={r.bookId} className="kj-tr off" title="This book isn't on this PC">
              {cells}
            </div>
          );
        })
      ) : (
        <div className="kj-tnone kh-mute">Nothing read {name} yet. The books you read show here with their time, pages and notes.</div>
      )}
    </section>
  );
}
