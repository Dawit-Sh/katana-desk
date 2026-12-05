// Home's books: Continue reading (Overview's card, Shelf's band, Stats' slim row) with "Your days with it", the
// books on the go (pastel cards, the shelf), up next, almost done, the week's most read and the newest files.
// Never a synopsis, a page or a chapter name: only covers, titles and your own reading figures.
import { useRef, useState } from "react";
import { agoShort, bookDaysView, dayLabel, fmtBytes, fmtName, hm, isPc, MONTHS, periodView, type HomeContinue, type HomeItem } from "../../lib/home";
import { Card, Dot, Go, HCover, Head, LEFT, Prog, RIGHT, Ring, Stroke, glideBy, pct, press, useBook, useRow } from "./parts";
import { useHomeCtx } from "./ctx";

/** A date is kept on one line ("Wed 25 Nov"): review round 1 found "Nov" alone on a line. */
const keep = (s: string) => s.replace(/ /g, "\u00a0");

const PASTELS = ["#ffd84d", "#b79cff", "#7fe3ef"];
const devDot = (d: string) => (isPc(d) ? "var(--kh-pc)" : "var(--kh-ph)");
const placeOf = (b: { fraction: number | null; page?: number | null; pages?: number | null }) => (b.page && b.pages ? `p. ${b.page} of ${b.pages}` : `${pct(b.fraction)}% read`);

function Where({ c }: { c: HomeContinue }) {
  const { phone, h } = useHomeCtx();
  const when = agoShort(c.lastAt ?? c.openedAt, h.at || Date.now());
  return (
    <span className="kh-where">
      <Dot c={devDot(c.lastDevice)} />
      Last read on {isPc(c.lastDevice) ? "this PC" : `your ${c.lastDevice || phone}`}
      {when ? ` · ${when}` : ""}
    </span>
  );
}

function HStats({ c }: { c: HomeContinue }) {
  const { h } = useHomeCtx();
  const bd = bookDaysView(h.bookDays), sit = bd.cols.reduce((s, x) => s + x.sittings, 0);
  return (
    <div className="kh-hstats">
      <div><b>{pct(c.fraction)}%</b><span>{c.page && c.pages ? `p. ${c.page} of ${c.pages}` : "read so far"}</span></div>
      {c.secsLeft != null ? (
        <div><b>{hm(c.secsLeft)}</b><span>left at your pace</span></div>
      ) : (
        <div><b>{bd.daysRead}</b><span>days read lately</span></div>
      )}
      {c.page && c.pages ? (
        <div><b>{Math.max(0, c.pages - c.page).toLocaleString("en-US")}</b><span>pages to go</span></div>
      ) : (
        <div><b>{sit}</b><span>sittings in two weeks</span></div>
      )}
    </div>
  );
}

/** "Your days with it": the book's last two weeks, how long each day (PC and phone) and how far in by its end. */
export function BookDays() {
  const { h, phone, acts } = useHomeCtx();
  const start = h.continue?.startFraction ?? null;
  const v = bookDaysView(h.bookDays, start, h.continue?.fraction ?? null);
  if (!v.cols.length) return null;
  const n = v.cols.length, y = (f: number | null) => (60 - ((f ?? 0) / v.maxFrac) * 56).toFixed(1);
  let step = `M0,60 L0,${y(v.cols[0].frac)}`;
  v.cols.forEach((c, i) => (step += ` L${(i * 140) / n},${y(c.frac)} L${((i + 1) * 140) / n},${y(c.frac)}`));
  const line = step.replace(/^M0,60 L/, "M");
  return (
    <div className="kh-bdays">
      <div className="kh-sh">
        <span className="kh-lab">Your days with it</span>
        <span className="kh-legend">
          <span><Dot c="var(--kh-pc)" sq /> PC</span>
          <span><Dot c="var(--kh-ph)" sq /> {phone}</span>
          <span><span className="kh-ln" /> how far in</span>
        </span>
      </div>
      <div className="kh-bdg">
        <div className="kh-bdc">
          <svg viewBox="0 0 140 60" preserveAspectRatio="none" aria-hidden="true">
            <path d={`${step} L140,60Z`} fill="var(--kh-ink)" fillOpacity=".06" />
            <path d={line} fill="none" stroke="var(--kh-ink)" strokeOpacity=".38" strokeWidth="1.4" vectorEffect="non-scaling-stroke" />
          </svg>
          {v.last != null && <span className="kh-bdend">{pct(v.last)}%</span>}
          <div className="kh-bdcols" style={{ gridTemplateColumns: `repeat(${n},minmax(0,1fr))` }}>
            {v.cols.map((c) => {
              const t = c.pc + c.dev;
              const tip = t
                ? `${dayLabel(c.day)} · ${c.sittings} sitting${c.sittings === 1 ? "" : "s"} · ${hm(t)}${c.pc && c.dev ? ` (PC ${hm(c.pc)}, phone ${hm(c.dev)})` : c.pc ? " on the PC" : ` on your ${phone}`}${c.frac != null ? ` · ${pct(c.frac)}% in by the end` : ""}`
                : `${dayLabel(c.day)} · not read`;
              return (
                <button type="button" key={c.day} className="kh-bdcol" aria-label={`${tip}: open the Journal`} data-tip={tip} onClick={() => acts.day(c.day)}>
                  {t ? (
                    <>
                      {c.dev > 0 && <i style={{ height: `${Math.min(100, (c.dev / v.maxSecs) * 100)}%`, background: "var(--kh-ph)" }} />}
                      {c.pc > 0 && <i style={{ height: `${Math.min(100, (c.pc / v.maxSecs) * 100)}%`, background: "var(--kh-pc)" }} />}
                    </>
                  ) : (
                    <i className="nil" />
                  )}
                </button>
              );
            })}
          </div>
          <div className="kh-bdx" style={{ gridTemplateColumns: `repeat(${n},minmax(0,1fr))` }}>
            {v.cols.map((c, i) => (
              <span key={c.day} className={i === n - 1 ? "now" : ""}>{dayLabel(c.day)[0]}</span>
            ))}
          </div>
        </div>
        <div className="kh-bdf">
          <div><b>{v.daysRead} of {n}</b><span>days you read it</span></div>
          <div><b>{v.avgSitting ? hm(v.avgSitting) : "–"}</b><span>an average sitting</span></div>
          {v.gain != null && start != null ? (
            <div><b>+{pct(v.gain)}%</b><span>{start <= 0.004 && v.firstDay ? `since you started, ${keep(dayLabel(v.firstDay))}` : `since ${keep(dayLabel(v.cols[0].day))}`}</span></div>
          ) : v.gain != null ? (
            <div><b>+{pct(v.gain)}%</b><span>in these two weeks{v.firstDay ? `, from ${dayLabel(v.firstDay).replace(/ \w+$/, "")}` : ""}</span></div>
          ) : (
            <div><b>{pct(v.last)}%</b><span>in by now</span></div>
          )}
        </div>
      </div>
    </div>
  );
}

function Segs({ p }: { p: number }) {
  const on = Math.round(p / 12.5);
  return (
    <div className="kh-segs">
      {Array.from({ length: 8 }, (_, i) => <i key={i} className={i < on ? "on" : ""} />)}
    </div>
  );
}

function NoBook() {
  const { acts } = useHomeCtx();
  return (
    <div className="kh-empty">
      <b>Nothing on the go yet</b>
      <span>Open a book and it waits for you here, with how far you got and how long is left.</span>
      <button type="button" className="kh-open" onClick={() => acts.go("local")}>Find a book in Local</button>
    </div>
  );
}

export function Hero() {
  const { h, acts } = useHomeCtx();
  const c = h.continue;
  const others = h.reading.filter((b) => b.bookId !== c?.bookId).slice(0, 3);
  return (
    <Card className="kh-herocard">
      <Head lab="Continue reading">
        <Go to="Local" onClick={() => acts.go("local")} />
      </Head>
      {c ? (
        <>
          <div className="kh-hero">
            <div {...press(() => acts.sheet(c.bookId))} className="kh-clk" aria-label={`${c.title}: the book's page`}>
              <HCover id={c.bookId} title={c.title} author={c.author} />
            </div>
            <div>
              <Where c={c} />
              <h3 className="kh-h3">{c.title}</h3>
              <div className="kh-mute">{[c.author, fmtName(c.format)].filter(Boolean).join(" · ")}</div>
              <Prog p={pct(c.fraction)} />
              <HStats c={c} />
              <button type="button" className="kh-open" onClick={() => acts.open(c.bookId)}>Open where you left off</button>
            </div>
          </div>
          <BookDays />
        </>
      ) : (
        <NoBook />
      )}
      {others.length > 0 && (
        <div className="kh-pastels" style={{ gridTemplateColumns: `repeat(3,minmax(0,1fr))` }}>
          {others.map((o, i) => (
            <div key={o.bookId} className="kh-pcard" style={{ background: PASTELS[i] }} {...press(() => acts.sheet(o.bookId))} aria-label={`${o.title}: the book's page`}>
              <HCover id={o.bookId} title={o.title} author={o.author} />
              <div>
                <b>{o.title}</b>
                <small>{pct(o.fraction)}% · {fmtName(o.format)}</small>
                <Segs p={pct(o.fraction)} />
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function UpRow({ o }: { o: HomeItem }) {
  const { acts } = useHomeCtx();
  return (
    <div className="kh-un" {...press(() => acts.sheet(o.bookId))} aria-label={`${o.title}: the book's page`}>
      <HCover id={o.bookId} title={o.title} author={o.author} />
      <div>
        <b>{o.title}</b>
        <small>{o.fraction ? `${pct(o.fraction)}% read` : "not started"}{o.author ? ` · ${o.author}` : ""}</small>
      </div>
      <span data-tip={`${pct(o.fraction)}% read`}><Ring pct={o.fraction ?? 0} size={30} sw={4} col="var(--kh-ink)" /></span>
    </div>
  );
}

/** Shelf's top band: the book big, and what's up next beside it. */
export function Band2() {
  const { h, acts } = useHomeCtx();
  const c = h.continue;
  // up to three: what's up next first, then the other books on the go (the board's "Up next")
  const seen = new Set<number>(c ? [c.bookId] : []);
  const next = [...h.upNext, ...h.reading].filter((b) => !seen.has(b.bookId) && (seen.add(b.bookId), true)).slice(0, 3);
  return (
    <Card className="kh-band2">
      {c ? (
        <>
          <div {...press(() => acts.sheet(c.bookId))} className="kh-clk" aria-label={`${c.title}: the book's page`}>
            <HCover id={c.bookId} title={c.title} author={c.author} />
          </div>
          <div>
            <div className="kh-lab">Continue reading</div>
            <Where c={c} />
            <h3 className="kh-h3b">{c.title}</h3>
            <div className="kh-mute">{[c.author, fmtName(c.format), c.size ? fmtBytes(c.size) : ""].filter(Boolean).join(" · ")}</div>
            <div className="kh-tickbar">
              <Prog p={pct(c.fraction)} style={{ height: 10, margin: 0 }} />
              {Array.from({ length: 9 }, (_, i) => <i key={i} style={{ left: `${(i + 1) * 10}%` }} />)}
            </div>
            <HStats c={c} />
            <div className="kh-btns">
              <button type="button" className="kh-open" onClick={() => acts.open(c.bookId)}>Open where you left off</button>
              <button type="button" className="kh-ghost" onClick={() => acts.sheet(c.bookId)}>Details</button>
            </div>
          </div>
        </>
      ) : (
        <div style={{ gridColumn: "1 / 3" }}><NoBook /></div>
      )}
      <div className="kh-upnext">
        <div className="kh-lab" style={{ marginBottom: 4 }}>Up next</div>
        {next.length ? next.map((o) => <UpRow key={o.bookId} o={o} />) : <span className="kh-mute kh-small">Books on your Reading next list show here.</span>}
      </div>
    </Card>
  );
}

function Bk({ o }: { o: HomeItem }) {
  const { h, acts } = useHomeCtx();
  const when = agoShort(o.openedAt, h.at || Date.now());
  return (
    <div className="kh-bk" {...press(() => acts.sheet(o.bookId))} aria-label={`${o.title}: the book's page`}>
      <HCover id={o.bookId} title={o.title} author={o.author} />
      <b>{o.title}</b>
      <small>{o.author ?? fmtName(o.format)}</small>
      <Prog p={pct(o.fraction)} />
      <div className="kh-pct"><Dot c={devDot(o.lastDevice)} />{pct(o.fraction)}%{when ? ` · ${when}` : ""}</div>
    </div>
  );
}

export function OnGo() {
  const { h, acts } = useHomeCtx();
  const row = useRef<HTMLDivElement>(null);
  const [ends, setEnds] = useState<[boolean, boolean]>([true, true]);
  useRow(row, () => {
    const s = row.current;
    if (!s) return;
    const l = s.scrollLeft < 4, r = s.scrollLeft + s.clientWidth > s.scrollWidth - 4;
    setEnds((e) => (e[0] === l && e[1] === r ? e : [l, r]));
  });
  const n = h.reading.length;
  const moved = () => {
    const s = row.current;
    if (s) setEnds([s.scrollLeft < 4, s.scrollLeft + s.clientWidth > s.scrollWidth - 4]);
  };
  return (
    <Card>
      <div className="kh-shelfh">
        <div>
          <div className="kh-lab">On the go</div>
          <div className="kh-h4">{n ? `${n} ${n === 1 ? "book" : "books"} you're reading` : "Nothing on the go"}</div>
        </div>
        <div className="kh-arrows">
          <button type="button" aria-label="Scroll left" disabled={ends[0]} onClick={() => glideBy(row.current, -420, moved)}><Stroke d={LEFT} /></button>
          <button type="button" aria-label="Scroll right" disabled={ends[1]} onClick={() => glideBy(row.current, 420, moved)}><Stroke d={RIGHT} /></button>
          <Go to="Local" onClick={() => acts.go("local")} />
        </div>
      </div>
      <div className="kh-shelf" ref={row}>
        {n ? h.reading.map((o) => <Bk key={o.bookId} o={o} />) : <span className="kh-mute kh-small">Books you've started and not finished line up here.</span>}
      </div>
    </Card>
  );
}

export function Recent({ n = 7 }: { n?: number }) {
  const { h, acts, libName } = useHomeCtx();
  const list = h.recentlyAdded.slice(0, n);
  return (
    <Card>
      <Head lab="Recently added" title={`New in ${libName}`}>
        <Go to="Local" onClick={() => acts.go("local")} />
      </Head>
      {list.length ? (
        list.map((b) => {
          const d = new Date(b.addedAt);
          return (
            <div key={b.bookId} className="kh-rl" {...press(() => acts.sheet(b.bookId))} aria-label={`${b.title}: the book's page`}>
              <HCover id={b.bookId} title={b.title} author={b.author} />
              <div><b>{b.title}</b><small>{b.author ?? " "}</small></div>
              <span className="kh-chip">{fmtName(b.format)}</span>
              <span className="kh-m">{fmtBytes(b.size)}</span>
              <span className="kh-m">{d.getDate()} {MONTHS[d.getMonth()]}</span>
            </div>
          );
        })
      ) : (
        <div className="kh-empty"><span>Books you add after your first scan show here, newest first.</span><button type="button" className="kh-open" onClick={() => acts.go("local")}>Add a folder in Local</button></div>
      )}
    </Card>
  );
}

export function Almost({ max = 4 }: { max?: number }) {
  const { h, phone, acts } = useHomeCtx();
  const L = h.almostDone.slice(0, max), n = h.almostDone.length;
  const title = n === 0 ? "None nearly done yet" : n === 1 ? "One you can finish soon" : n === 2 ? "Two you can finish soon" : `${n} you can finish soon`;
  return (
    <Card>
      <Head lab="Almost there" title={title} />
      {L.length ? (
        <div className="kh-alm">
          {L.map((b) => (
            <div key={b.bookId} className="kh-ac" {...press(() => acts.sheet(b.bookId))} aria-label={`${b.title}: the book's page`}>
              <HCover id={b.bookId} title={b.title} author={b.author} />
              <div>
                <b>{b.title}</b>
                <div className="kh-pc2">{pct(b.fraction)}%</div>
                <small className="kh-mute">{b.secsLeft != null ? `${hm(b.secsLeft)} left` : "nearly done"} · last on {isPc(b.lastDevice) ? "PC" : b.lastDevice || phone}</small>
                <br />
                <button
                  type="button"
                  className="kh-open"
                  onClick={(e) => {
                    e.stopPropagation();
                    acts.open(b.bookId);
                  }}
                >
                  Finish it
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <span className="kh-mute kh-small">Books past 80% show here, so you can see what's one sitting away.</span>
      )}
    </Card>
  );
}

function TopRow({ id, title, seconds, i }: { id: number; title: string; seconds: number; i: number }) {
  const { acts } = useHomeCtx();
  const b = useBook(id);
  return (
    <div className="kh-tp" {...press(() => acts.sheet(id))} aria-label={`${title}: the book's page`}>
      <HCover id={id} title={title} author={b?.author} />
      <div><b>{title}</b><small>{[b?.author, b ? `${pct(b.fraction)}% read` : ""].filter(Boolean).join(" · ") || " "}</small></div>
      <div className="kh-tm">{hm(seconds)}<small>#{i + 1}</small></div>
    </div>
  );
}

export function Top5({ n = 5 }: { n?: number }) {
  const { h, per, acts } = useHomeCtx();
  const q = periodView(h, per), L = q.top.slice(0, n);
  return (
    <Card className="kh-fill">
      <Head lab="Most read" title={`Top ${Math.max(1, Math.min(n, L.length || n))} ${q.name}`}>
        <Go to="Journal" onClick={() => acts.go("journal")} />
      </Head>
      {L.length ? (
        <div className={`kh-tops ${L.length >= 4 ? "kh-grow" : ""}`}>{L.map((t, i) => <TopRow key={t.bookId} id={t.bookId} title={t.title} seconds={t.seconds} i={i} />)}</div>
      ) : (
        <span className="kh-mute kh-small">Nothing read {q.name} yet. The books you read most land here, with their time.</span>
      )}
    </Card>
  );
}

/** Stats' slim row: the book one click away. */
export function Slim() {
  const { h, phone, acts } = useHomeCtx();
  const c = h.continue;
  if (!c)
    return (
      <Card className="kh-slim">
        <div className="kh-grow"><div className="kh-lab kh-lab11">Continue reading</div><span className="kh-mute">Nothing on the go yet</span></div>
        <button type="button" className="kh-open" onClick={() => acts.go("local")}>Find a book</button>
      </Card>
    );
  const when = agoShort(c.lastAt ?? c.openedAt, h.at || Date.now());
  return (
    <Card className="kh-slim">
      <div {...press(() => acts.sheet(c.bookId))} className="kh-clk kh-slimcov" aria-label={`${c.title}: the book's page`}>
        <HCover id={c.bookId} title={c.title} author={c.author} />
      </div>
      <div className="kh-grow">
        <div className="kh-lab kh-lab11">Continue reading</div>
        <div className="kh-ell"><b>{c.title}</b> <span className="kh-mute">· {placeOf(c)} · last on {isPc(c.lastDevice) ? "this PC" : `your ${c.lastDevice || phone}`}{when ? `, ${when}` : ""}</span></div>
      </div>
      <Prog p={pct(c.fraction)} />
      <span className="kh-mono kh-mute kh-13">{pct(c.fraction)}%</span>
      <button type="button" className="kh-open" onClick={() => acts.open(c.bookId)}>Continue</button>
    </Card>
  );
}
