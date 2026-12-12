// Home's charts, each its own kind: reading time as stacked squares, the year as a grid, today's sittings as a
// barcode, the week as a timeline, the months as pills, the library as the pebble pie.
// Board: dots, heat, barcode / sittingsBar, timeline, pills, pebble.
import { Fragment, useMemo, useState } from "react";
import {
  bestMonth, clock, dayLabel, dayShort, dotColumns, gridReadOff, HEAT_SHORT, HEAT_SLOTS, heatMix, hm, kindParts, libraryParts, MONTHS,
  MONTHS_LONG, parseDay, pctLabel, SIT_AXIS, sitBar, slotName, squares, twoWeekGrid, fmtBytes, fmtInt, type Sitting,
} from "../../lib/home";
import { pebblePie } from "../../lib/pebble";
import { Card, CountUp, Dot, Go, Head, press, useBook } from "./parts";
import { useHomeCtx } from "./ctx";
import { useHomePrefs } from "./prefs";

// ---------- reading time: stacked squares (ref 1) ----------
export function Dots({ minH = 180 }: { minH?: number }) {
  const { h, per, phone, acts } = useHomeCtx();
  const d = dotColumns(h, per), n = d.cols.length, every = n > 14 ? 3 : 1;
  const both = d.cols.some((c) => !c.split && !c.dim && !c.future && c.total > 0);
  return (
    <Card className="kh-dmcard" style={{ ["--dmh" as string]: `${minH}px` }}>
      <div className="kh-ch">
        <span className="kh-lab">Reading time · {per === "week" ? "this week" : per === "month" ? "last 30 days" : "this year"}</span>
        <span className="kh-legend">
          {d.split && <span><Dot c="var(--kh-pc)" sq /> PC</span>}
          {d.split && <span><Dot c="var(--kh-ph)" sq /> {phone}</span>}
          {both && <span><Dot c="var(--kh-all)" sq /> {d.split ? "both, before this week" : "PC and phone"}</span>}
          {d.dim && <span><span className="kh-dot" style={{ background: "var(--kh-mute)", opacity: 0.45, borderRadius: 2 }} /> last week</span>}
          <span className="kh-mono">1 square = {hm(d.unit * 60)}</span>
        </span>
      </div>
      <div className="kh-dmwrap">
        <div className="kh-dmy">{d.top.map((t, i) => <span key={i}>{t}</span>)}</div>
        <div className="kh-dm" style={{ gridTemplateColumns: `repeat(${n},minmax(0,1fr))` }}>
          {d.cols.map((c, i) => {
            const s = squares(c, d.unit), cells = [];
            for (let r = 11; r >= 0; r--) cells.push(<i key={r} className={s.all ? (r < s.all ? "sq-all" : "") : r < s.pc ? "sq-pc" : r < s.pc + s.dev ? "sq-ph" : ""} />);
            const tip = c.future ? `${c.full} · not yet` : c.split ? `${c.full} · PC ${hm(c.pc)} · ${phone} ${hm(c.dev)}` : `${c.full} · ${c.total ? hm(c.total) : "nothing read"}`;
            const go = () => (c.day ? acts.day(c.day) : acts.go("journal"));
            return (
              <div key={i} className={`kh-c ${c.dim ? "dim" : ""}`} data-tip={tip} {...(c.future ? {} : press(go))} aria-label={c.future ? undefined : `${tip}: open the Journal`}>
                {cells}
              </div>
            );
          })}
        </div>
        <div className="kh-dmx" style={{ gridTemplateColumns: `repeat(${n},minmax(0,1fr))` }}>
          {d.cols.map((c, i) => <span key={i}>{i % every && i !== n - 1 ? "" : c.label}</span>)}
        </div>
      </div>
    </Card>
  );
}

// ---------- when you read: two weeks of days across, two-hour slots down (ref 2's rounded tiles) ----------
const WD2 = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const mixOf = (v: number) => `color-mix(in srgb,var(--kh-pink) ${v}%,var(--kh-panel))`;
/** The board's grid: last week's Monday to this Sunday, 6 am to 6 am in two-hour slots; a click opens that day in the
 *  Journal. Below it, what the squares say (the busiest two hours and day, nights, mornings). */
export function Heat({ short, sum, aspect = 1.38 }: { short?: boolean; sum?: boolean; aspect?: number }) {
  const { h, acts } = useHomeCtx();
  const g = useMemo(() => twoWeekGrid(h), [h]);
  const ro = gridReadOff(g);
  const rows = short ? HEAT_SHORT : HEAT_SLOTS, n = g.days.length;
  return (
    <Card className="kh-heatcard kh-fill">
      <div className="kh-ch">
        <span className="kh-lab">When you read{short ? "" : " · two weeks"}</span>
        <span className="kh-legend">
          <span>less</span>
          {[25, 45, 70, 100].map((v) => <span key={v} className="kh-dot" style={{ borderRadius: 3, background: mixOf(v) }} />)}
          <span>more</span>
        </span>
      </div>
      <div className="kh-heat2" style={{ gridTemplateColumns: `${short ? 26 : 42}px repeat(${n},minmax(0,1fr))`, gridTemplateRows: `repeat(${rows.length},auto) min-content` }}>
        {rows.map((r, ri) => (
          <Fragment key={ri}>
            <span className="kh-hd">{r}</span>
            {g.days.map((d, ci) => {
              const v = d.slots[ri], m = heatMix(v);
              if (d.future)
                return <i key={ci} className="kh-t" style={{ aspectRatio: aspect, background: `color-mix(in srgb,var(--kh-mute) ${12 + ((ri * 7 + ci * 13) % 20)}%,transparent)` }} data-tip={`${dayLabel(d.day)} · not yet`} />;
              const tip = `${dayLabel(d.day)} · ${slotName(ri)} · ${v ? hm(v) : "nothing read"}`;
              return <i key={ci} className="kh-t on" style={{ aspectRatio: aspect, background: m ? mixOf(m) : "var(--kh-faint)" }} data-tip={tip} {...press(() => acts.day(d.day))} aria-label={`${tip}: open the Journal`} />;
            })}
          </Fragment>
        ))}
        <span />
        {g.days.map((d, i) => {
          const dt = parseDay(d.day).getDate();
          return <span key={d.day} className="kh-dd">{short ? (i % 2 && n > 7 ? "" : dt) : <>{WD2[i % 7]}<br />{dt}</>}</span>;
        })}
      </div>
      {sum && ro && (
        <div className="kh-small3 kh-hsum" style={{ gridTemplateColumns: `repeat(${short ? 2 : 4},minmax(0,1fr))` }}>
          <div><b>{ro.busiest}</b><span>your busiest two hours</span></div>
          <div><b>{ro.day}</b><span>your busiest day</span></div>
          <div><b>{ro.night}%</b><span>read after 8 pm</span></div>
          <div><b>{ro.morning}%</b><span>read before noon</span></div>
        </div>
      )}
      {sum && !ro && <div className="kh-small3"><span className="kh-mute kh-small" style={{ gridColumn: "1 / -1" }}>Read a few sittings and your busiest hours and days show here.</span></div>}
    </Card>
  );
}

// ---------- today's sittings: a barcode of the day, 6 am to 6 am (ref 4) ----------
function Code({ S, height = 56 }: { S: Sitting[]; height?: number }) {
  const { phone } = useHomeCtx();
  return (
    <div className="kh-code" style={{ height }}>
      {Array.from({ length: 11 }, (_, i) => <i key={`l${i}`} className="kh-gl" style={{ left: `${((i + 1) * 100) / 12}%` }} />)}
      {S.map((s, i) => <Bar key={i} s={s} phone={phone} />)}
    </div>
  );
}
function Bar({ s, phone }: { s: Sitting; phone: string }) {
  const b = useBook(s[3]);
  const { left, width } = sitBar(s[0], s[1]);
  const title = b?.title ?? (s[3] == null ? "a book that's only on your phone" : "a book");
  return <i style={{ left: `${left}%`, width: `${width}%`, background: s[2] === "pc" ? "var(--kh-pc)" : "var(--kh-ph)" }} data-tip={`${clock(s[0])}–${clock(s[1])} · ${title} · ${s[2] === "pc" ? "PC" : phone}`} />;
}
function SitRow({ s }: { s: Sitting }) {
  const { acts } = useHomeCtx();
  const b = useBook(s[3]);
  const mins = Math.max(1, Math.round((s[1] - s[0]) / 60000));
  const inner = (
    <>
      <span className="kh-dot" style={{ background: s[2] === "pc" ? "var(--kh-pc)" : "var(--kh-ph)" }} />
      <span className="kh-mono">{clock(s[0])}–{clock(s[1])}</span>
      <b>{b?.title ?? "A book only on your phone"}</b>
      <span className="kh-mono kh-mute">{mins} m</span>
    </>
  );
  return b ? (
    <div className="kh-sit" {...press(() => acts.sheet(b.id))} aria-label={`${b.title}: the book's page`}>{inner}</div>
  ) : (
    <div className="kh-sit off">{inner}</div>
  );
}
export function Sittings({ list = 4 }: { list?: number }) {
  const { h, acts } = useHomeCtx();
  const t = h.todayDetail, S = t.sittings;
  return (
    <Card>
      <div className="kh-ch">
        <span className="kh-lab">Today's sittings</span>
        <button type="button" className="kh-dlink kh-mono" onClick={() => acts.day(h.today)} title="Today in your Journal">{dayLabel(h.today)}</button>
      </div>
      <div className="kh-sitn">
        <div><b className="kh-mono">{S.length}</b><div className="kh-mute">{S.length === 1 ? "sitting" : "sittings"}</div></div>
        <div><b className="kh-mono">{hm(t.seconds)}</b><div className="kh-mute">read</div></div>
        <div><b className="kh-mono">{t.firstAt ? clock(t.firstAt) : "–"}</b><div className="kh-mute">first page</div></div>
      </div>
      <Code S={S} />
      <div className="kh-axis">{SIT_AXIS.map((a, i) => <span key={i}>{a}</span>)}</div>
      {S.length > 0 ? (
        <div className="kh-sits">
          {S.slice(-list).map((s, i) => <SitRow key={i} s={s} />)}
          {S.length > list && <button type="button" className="kh-dlink" onClick={() => acts.day(h.today)}>{S.length - list} more in the Journal</button>}
        </div>
      ) : (
        <div className="kh-sits"><span className="kh-mute kh-small">Nothing read yet today. Each sitting shows here, PC and phone.</span></div>
      )}
    </Card>
  );
}

// ---------- the last seven days: a timeline of sittings (ref 4) ----------
export function Timeline() {
  const { h, phone, acts } = useHomeCtx();
  const days = h.weekSittings.slice(-7);
  return (
    <Card className="kh-fill">
      <Head lab={`Sittings · last ${days.length} days`} title="When and where you read">
        <span className="kh-legend">
          <span><Dot c="var(--kh-pc)" /> PC</span>
          <span><Dot c="var(--kh-ph)" /> {phone}</span>
        </span>
      </Head>
      <div className="kh-tl">
        {days.map(([d, S], i) => (
          <TlRow key={d} label={i === days.length - 1 ? "Today" : dayShort(d)} today={i === days.length - 1} onDay={() => acts.day(d)} sum={S.length ? hm(S.reduce((m, s) => m + (s[1] - s[0]) / 1000, 0)) : "–"}>
            <Code S={S} height={22} />
          </TlRow>
        ))}
        <span className="kh-ax">{SIT_AXIS.map((a, i) => <span key={i}>{a}</span>)}</span>
      </div>
    </Card>
  );
}
function TlRow({ label, today, sum, onDay, children }: { label: string; today: boolean; sum: string; onDay: () => void; children: React.ReactNode }) {
  return (
    <>
      <button type="button" className={`kh-day ${today ? "today" : ""}`} onClick={onDay} title="Open this day in the Journal">{label}</button>
      <div className="kh-clk" {...press(onDay)} aria-label={`${label}: open the Journal`}>{children}</div>
      <span className="kh-sum">{sum}</span>
    </>
  );
}

// ---------- hours each month: tall pills, this month in the highlight colour (ref 5) ----------
export function Pills({ sum, height }: { sum?: boolean; height?: number }) {
  const { h, acts } = useHomeCtx();
  const cur = parseDay(h.today).getMonth();
  const [sel, setSel] = useState(cur);
  const v = h.months.slice(0, 12), mx = Math.max(1, ...v);
  const best = bestMonth(v, cur);
  const done = cur > 0 ? v.slice(0, cur) : v.slice(0, 1);
  const lab = (i: number) => `${MONTHS[i]} · ${v[i] ? hm(v[i]) : "nothing"}${i === cur ? " so far" : ""}`;
  const title = !best ? `No reading in ${h.year.year} yet` : best.isNow ? `${MONTHS_LONG[best.i]} is your biggest month yet` : `${MONTHS_LONG[best.i]} was your biggest month`;
  return (
    <Card className="kh-fill">
      <Head lab={`Hours each month · ${h.year.year}`} title={title}>
        <Go to="Journal" onClick={() => acts.go("journal")} />
      </Head>
      <div className="kh-pills" style={height ? ({ "--plh": `${height}px` } as React.CSSProperties) : undefined}>
        {v.map((x, i) => (
          <button type="button" key={i} className={`kh-pl ${i === sel ? "cur" : ""} ${i === 0 ? "first" : i === 11 ? "last" : ""} ${i > cur ? "fut" : ""}`} aria-label={lab(i)} aria-pressed={i === sel} onClick={() => setSel(i)} data-tip={i === sel ? undefined : lab(i)}>
            <i style={{ height: `${Math.max(12, (x / mx) * 100)}%`, opacity: x ? undefined : 0.35 }} />
            {i === sel && <span className="kh-ptip">{lab(i)}</span>}
          </button>
        ))}
      </div>
      <div className="kh-plx">{MONTHS.map((m, i) => <span key={i}>{m[0]}</span>)}</div>
      {sum && (
        <div className="kh-small3">
          <div><b className="kh-nw">{hm(v.reduce((a, b) => a + b, 0))}</b><span>{h.year.year} so far</span></div>
          <div><b className="kh-nw">{hm(done.reduce((a, b) => a + b, 0) / Math.max(1, done.length))}</b><span>a month, on average</span></div>
          {/* review: "Nov · 22 h 59 m" left "m" alone on a line in a third of the card, so the month goes in the label */}
          <div><b className="kh-nw">{best ? hm(v[best.i]) : "–"}</b><span>{best ? `${MONTHS[best.i]}, your best month` : "your best month"}</span></div>
        </div>
      )}
    </Card>
  );
}

// ---------- what's in the library: the pebble pie (ref 2), by kind (Books) or by size (Space), round 2 ----------
export function Pebble() {
  const { h, libName, ck, acts } = useHomeCtx();
  const mode = useHomePrefs((p) => p.pie);
  const setPrefs = useHomePrefs((p) => p.set);
  const kinds = useMemo(() => kindParts(h.library.kinds), [h.library.kinds]);
  const books = mode === "books" && kinds.length > 0;
  const space = useMemo(() => libraryParts(h.library.formats), [h.library.formats]);
  const parts = books ? kinds : space.map((p, i) => ({ ...p, fill: i }));
  const pie = useMemo(() => (parts.length ? pebblePie(parts.map((p) => p.share * 100), books ? "books" : "space") : null), [parts, books]);
  const [hov, setHov] = useState<number | null>(null);
  const what = books ? "of your books" : "of the space";
  // Space (board pebble()): the room itself is the big figure, in GB; a library under 0.1 GB keeps the book count
  const bigGb = h.library.bytes >= 0.1e9 ? Math.round(h.library.bytes / 1e8) / 10 : 0;
  const tip = (i: number) => `${parts[i].tip} · ${pctLabel(parts[i].share)} ${what}${books ? "" : ` · ${parts[i].detail}`}`;
  return (
    <Card className="kh-pebc">
      <Head lab={books ? `What's in ${libName}` : `What fills ${libName}`}>
        <span className="kh-hacts">
        {kinds.length > 0 && (
          <span className="kh-aseg kh-pmode" role="group" aria-label="Count by">
            {(
              [
                ["books", "Books"],
                ["space", "Space"],
              ] as const
            ).map(([m, l]) => (
              <button type="button" key={m} aria-pressed={(books ? "books" : "space") === m} onClick={() => setPrefs({ pie: m })}>
                {l}
              </button>
            ))}
          </span>
        )}
        <Go to="Local" onClick={() => acts.go("local")} />
        </span>
      </Head>
      {pie ? (
        <div className="kh-pebg">
          <div className="kh-pebl">
            {books || !bigGb ? (
              <>
                <div className="kh-big"><CountUp key={ck} id="books" value={h.library.books} /></div>
                <div className="kh-mute">
                  {books ? "books, by what they are" : `${h.library.books === 1 ? "book" : "books"} · ${fmtBytes(h.library.bytes)}`}
                  {/* api.md: books the background sort hasn't reached yet count as Unsorted meanwhile */}
                  {books && (h.library.kindsPending ?? 0) > 0 && <> · {fmtInt(h.library.kindsPending ?? 0)} still being sorted</>}
                </div>
              </>
            ) : (
              <>
                <div className="kh-big"><CountUp key={ck} id="gb" f="d1" value={bigGb} /><small className="kh-unit"> GB</small></div>
                <div className="kh-mute">{fmtInt(h.library.books)} {h.library.books === 1 ? "book" : "books"}, by the room they take</div>
              </>
            )}
            <div className="kh-lst" onMouseLeave={() => setHov(null)}>
              {parts.map((p, i) => (
                <div key={p.name} className={`kh-lrow ${hov === i ? "hl" : ""}`} onMouseEnter={() => setHov(i)} data-tip={tip(i)} {...press(() => acts.go("local"))}>
                  <span><i className="kh-sw" style={{ background: `var(--kh-pf${p.fill})` }} />{p.name} · {pctLabel(p.share)}</span>
                  <span>{p.detail}</span>
                </div>
              ))}
            </div>
            <div className="kh-pebf">
              <div><span>Authors</span><b>{fmtInt(h.library.authors)}</b></div>
              <div><span>Files gone</span><b>{fmtInt(h.library.gone)}</b></div>
            </div>
          </div>
          <svg className={`kh-pie ${hov != null ? "hov" : ""}`} viewBox="-6 -6 212 212" role="img" aria-label={books ? "Your books by kind" : `What fills ${libName} by size`} onMouseLeave={() => setHov(null)}>
            {pie.pieces.map((G, i) => {
              const dx = G.c[0] - G.J[0], dy = G.c[1] - G.J[1], k = 4 / (Math.hypot(dx, dy) || 1);
              return (
                <path
                  key={`p${i}`}
                  className={`kh-seg ${hov === i ? "on" : ""}`}
                  d={G.d}
                  style={{ fill: `var(--kh-pf${parts[i].fill})`, ["--tx" as string]: `${(dx * k).toFixed(1)}px`, ["--ty" as string]: `${(dy * k).toFixed(1)}px` }}
                  data-tip={tip(i)}
                  onMouseEnter={() => setHov(i)}
                  onClick={() => acts.go("local")}
                />
              );
            })}
            {pie.pieces.map((G, i) => (
              <text key={`t${i}`} x={G.c[0].toFixed(1)} y={(G.c[1] + 4.5).toFixed(1)} textAnchor="middle" style={{ fill: `var(--kh-pt${parts[i].fill})` }}>
                {pctLabel(parts[i].share)}
              </text>
            ))}
          </svg>
        </div>
      ) : (
        <div className="kh-empty">
          <b>No books here yet</b>
          <span>Add a folder of books and this shows what fills it, by kind and by size.</span>
          <button type="button" className="kh-open" onClick={() => acts.go("local")}>Add a folder in Local</button>
        </div>
      )}
    </Card>
  );
}
