// Home's figures: the four big numbers (Overview's cards, Stats' band), today's goal gauge, PC against phone,
// what you kept this month, and Shelf's side rail. Board: kpis, bignums, gauge, split, bubbles, rail.
import { useEffect, useRef, useState } from "react";
import { GOALS } from "../../lib/heat";
import { addDays, clock, hm, periodView, streakTicks } from "../../lib/home";
import { Card, CountUp, Dot, Go, Head, Ring, press } from "./parts";
import { useHomeCtx } from "./ctx";

const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many);

function Spark({ v, hi }: { v: number[]; hi: number }) {
  const mx = Math.max(1, ...v);
  return (
    <div className="kh-spark" aria-hidden="true">
      {v.map((x, i) => (
        <i key={i} className={i === hi ? "hi" : ""} style={{ height: 4 + (x / mx) * 30 }} />
      ))}
    </div>
  );
}

function Ticks({ days, best }: { days: number; best: number }) {
  const { n, on } = streakTicks(days, best);
  const lines = [];
  for (let i = 0; i < n; i++) {
    const a = Math.PI * (1 - i / (n - 1 || 1)), x = 26 + 22 * Math.cos(a), y = 28 - 22 * Math.sin(a), x2 = 26 + 15 * Math.cos(a), y2 = 28 - 15 * Math.sin(a);
    lines.push(
      <line key={i} x1={x2.toFixed(1)} y1={y2.toFixed(1)} x2={x.toFixed(1)} y2={y.toFixed(1)} style={{ stroke: i < on ? "var(--kh-lime)" : "currentColor" }} strokeOpacity={i < on ? 1 : 0.25} strokeWidth={3} strokeLinecap="round" />,
    );
  }
  return (
    <svg className="kh-ticks" width="52" height="32" viewBox="0 0 52 32" data-tip={`${days} ${plural(days, "day")} in a row · your best is ${Math.max(days, best)}`}>
      {lines}
    </svg>
  );
}

/** The last seven days, lit where you read (the streak's own little row). */
function last7(h: ReturnType<typeof useHomeCtx>["h"]) {
  const m = new Map(h.year.days);
  return Array.from({ length: 7 }, (_, i) => (m.get(addDays(h.today, i - 6)) ?? 0) > 0);
}

/** The pages turned in the period: the second figure, with its change (the week) or how many days were read. */
function second(q: ReturnType<typeof periodView>) {
  return { lab: "Pages turned", v: q.pages, unit: plural(q.pages, "page"), note: q.pagesChange?.text ?? `${q.daysRead} of ${q.daysSoFar} days read`, up: q.pagesChange?.up };
}

export function Kpis() {
  const { h, per, ck } = useHomeCtx();
  const q = periodView(h, per), s2 = second(q);
  const readToday = h.todayDetail.seconds > 0;
  const fin = [h.finished.week, h.periods.month.finished, h.periods.year.finished], fi = per === "week" ? 0 : per === "month" ? 1 : 2;
  const finName = ["this week", "in the last 30 days", "this year"];
  const card = (lab: string, v: React.ReactNode, unit: string, foot: [React.ReactNode, React.ReactNode], extra: React.ReactNode, up?: boolean) => (
    <Card className="kh-kpi">
      <div className="kh-lab">{lab}</div>
      <div className="kh-v">
        {v}
        {unit && <small>{unit}</small>}
      </div>
      {extra}
      <div className="kh-foot">
        <span>{foot[0]}</span>
        <span className={up == null ? "" : up ? "kh-up" : "kh-down"}>{foot[1]}</span>
      </div>
    </Card>
  );
  return (
    <div className="kh-row kh-kpirow">
      {card("Time read", <CountUp key={ck} id={`time-${per}`} value={q.seconds / 60} f="hm" />, "", [q.name, q.change?.text ?? (per === "year" ? `${h.year.days.length} reading days` : "")], <Spark v={q.spark} hi={q.hi} />, q.change?.up)}
      {card(
        s2.lab,
        <CountUp key={ck} id={`second-${per}`} value={s2.v} />,
        s2.unit,
        [q.name, s2.note],
        q.pagesSpark ? (
          <Spark v={q.pagesSpark} hi={q.pagesSpark.length - 1} />
        ) : (
          <div className="kh-kring" data-tip={`${q.daysRead} of ${q.daysSoFar} days read ${q.name}`}>
            <Ring pct={q.daysRead / Math.max(1, q.daysSoFar)} size={34} sw={5} col="var(--kh-blue)" />
          </div>
        ),
        s2.up,
      )}
      {card("Streak", <CountUp key={ck} id="streak" value={h.streak.days} />, plural(h.streak.days, "day"), [`best: ${Math.max(h.streak.best, h.streak.days)} ${plural(Math.max(h.streak.best, h.streak.days), "day")}`, readToday ? "read today" : "not yet today"], <Ticks days={h.streak.days} best={h.streak.best} />, readToday ? true : undefined)}
      {card(
        "Finished",
        <CountUp key={ck} id={`finished-${per}`} value={q.finished} />,
        plural(q.finished, "book"),
        [q.name, per === "year" ? `${fin[1]} in the last 30 days` : `${fin[2]} this year`],
        <div className="kh-fin" aria-hidden="true">
          {fin.map((v, i) => (
            <i key={i} className={i === fi ? "hi" : ""} style={{ height: 6 + Math.sqrt(v / Math.max(1, ...fin)) * 26 }} data-tip={`${v} finished ${finName[i]}`} />
          ))}
        </div>,
      )}
    </div>
  );
}

export function BigNums() {
  const { h, per, ck } = useHomeCtx();
  const q = periodView(h, per), s2 = second(q);
  const c = (lab: string, v: React.ReactNode, unit: string, sub: React.ReactNode) => (
    <div>
      <div className="kh-lab">{lab}</div>
      <div className="kh-n">
        {v}
        {unit && <small>{unit}</small>}
      </div>
      <div className="kh-c2">{sub}</div>
    </div>
  );
  return (
    <Card className="kh-bignums">
      {c(`Time read · ${q.name}`, <CountUp key={ck} id={`time-${per}`} value={q.seconds / 60} f="hm" />, "", q.change ? <span className={q.change.up ? "kh-up" : "kh-down"}>{q.change.text}</span> : <span className="kh-mute">{q.daysRead} reading days</span>)}
      {c(s2.lab, <CountUp key={ck} id={`second-${per}`} value={s2.v} />, s2.unit, <span className={s2.up == null ? "kh-mute" : s2.up ? "kh-up" : "kh-down"}>{s2.note}</span>)}
      {c("Streak", <CountUp key={ck} id="streak" value={h.streak.days} />, plural(h.streak.days, "day"), <span className="kh-mute">best {Math.max(h.streak.best, h.streak.days)} · {h.todayDetail.seconds > 0 ? "read today" : "not yet today"}</span>)}
      {c("Finished", <CountUp key={ck} id={`finished-${per}`} value={q.finished} />, plural(q.finished, "book"), <span className="kh-mute">{q.name}</span>)}
    </Card>
  );
}

/** The goal's own pill: a click shows the goals to pick from. */
export function GoalPick({ cls = "kh-pill", label }: { cls?: string; label: string }) {
  const { goal, setGoal } = useHomeCtx();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", off);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", off);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <div className="kh-gpick" ref={box}>
      <button type="button" className={cls} aria-expanded={open} title="Change the daily goal" onClick={() => setOpen((o) => !o)}>
        {label}
      </button>
      {open && (
        <div className="kh-gpop" role="dialog" aria-label="Daily goal">
          <div className="kh-lab">Daily goal</div>
          <div className="kh-gpg">
            {GOALS.map((g) => (
              <button
                type="button"
                key={g}
                aria-pressed={g === goal}
                onClick={() => {
                  setGoal(g);
                  setOpen(false);
                }}
              >
                {g} min
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function Gauge() {
  const { h, goal } = useHomeCtx();
  const read = Math.round(h.goal.todaySeconds / 60), p = Math.min(1, read / Math.max(1, goal)), r = 70, cx = 90, cy = 86;
  const pt = (a: number) => `${(cx + r * Math.cos(a)).toFixed(1)} ${(cy - r * Math.sin(a)).toFixed(1)}`;
  const a1 = Math.PI * (1 - p);
  return (
    <Card className="kh-goal">
      <div className="kh-ch">
        <span className="kh-lab">Today's goal</span>
        <GoalPick label={`${goal} min a day`} />
      </div>
      <svg viewBox="0 0 180 100" className="kh-gauge" role="img" aria-label={`${Math.round(p * 100)}% of today's goal`}>
        <path d={`M${pt(Math.PI)} A${r} ${r} 0 0 1 ${pt(0)}`} stroke="rgba(255,255,255,.28)" strokeWidth="16" fill="none" strokeLinecap="round" />
        {p > 0 && <path d={`M${pt(Math.PI)} A${r} ${r} 0 0 1 ${pt(p >= 1 ? 0 : a1)}`} stroke="#fff" strokeWidth="16" fill="none" strokeLinecap="round" />}
        <text x="90" y="78" textAnchor="middle" className="kh-gt1">{Math.round(p * 100)}%</text>
        <text x="90" y="95" textAnchor="middle" className="kh-gt2">{p >= 1 ? "goal met today" : "of today's goal"}</text>
      </svg>
      <div className="kh-glass">
        <div><b>{read} m</b><span>Read today</span></div>
        <div><b>{goal} m</b><span>Goal</span></div>
        <div><b>{Math.max(0, goal - read)} m</b><span>Left</span></div>
      </div>
    </Card>
  );
}

export function Split() {
  const { h, per, phone, hasPhone, acts } = useHomeCtx();
  const q = periodView(h, per).split;
  const w = { pcSeconds: q.pc, deviceSeconds: q.dev, sittings: q.sittings, pages: q.pages, avgSittingSeconds: per === "week" ? h.week.avgSittingSeconds : q.sittings ? (q.pc + q.dev) / q.sittings : 0 };
  const tot = w.pcSeconds + w.deviceSeconds;
  const a = tot ? Math.round((w.pcSeconds / tot) * 100) : 100, b = 100 - a;
  return (
    <Card>
      <div className="kh-ch">
        <span className="kh-lab">PC and phone · {q.name}</span>
        <span className="kh-legend">
          <span><Dot c="var(--kh-pc)" /> PC</span>
          <span><Dot c="var(--kh-ph)" /> {phone}</span>
        </span>
      </div>
      <div className="kh-two">
        <div><b>{hm(w.pcSeconds)}</b><span className="kh-mute">on this PC</span></div>
        <div style={{ textAlign: "right" }}><b>{hm(w.deviceSeconds)}</b><span className="kh-mute">on your phone</span></div>
      </div>
      <div className="kh-split">
        {!tot && <i style={{ width: "100%", background: "var(--kh-faint)" }} data-tip={`Nothing read ${q.name} yet`} />}
        {tot > 0 && a > 0 && <i style={{ width: `${a}%`, background: "var(--kh-pc)" }} data-tip={`PC · ${hm(w.pcSeconds)} · ${a}%`} />}
        {b > 0 && <i style={{ width: `${b}%`, background: "var(--kh-ph)" }} data-tip={`${phone} · ${hm(w.deviceSeconds)} · ${b}%`} />}
      </div>
      {hasPhone ? (
        <div className="kh-splitpct"><span>{tot ? `${a}% PC` : "nothing read yet"}</span><span>{tot ? `${b}% phone` : ""}</span></div>
      ) : (
        <button type="button" className="kh-link" onClick={() => acts.settings("wifi")}>No phone yet: pair Katana on your phone in Settings › Sync on this Wi-Fi</button>
      )}
      <div className="kh-small3">
        <div><b>{w.sittings}</b><span>Sittings</span></div>
        <div><b>{w.sittings ? hm(w.avgSittingSeconds) : "–"}</b><span>Average sitting</span></div>
        <div><b>{w.pages.toLocaleString("en-US")}</b><span>Pages</span></div>
      </div>
    </Card>
  );
}

export function Bubbles() {
  const { h, acts } = useHomeCtx();
  const v: [string, number, string, () => void, string][] = [
    ["Highlights", h.kept.highlights, "#b79cff", () => acts.go("bookmarks"), "highlights (Bookmarks)"],
    ["Words", h.kept.words, "#59dde6", () => acts.go("words"), "words looked up (My words)"],
    ["Notes", h.kept.notes, "#ff8a6b", () => acts.go("bookmarks"), "notes (Bookmarks)"],
  ];
  const mx = Math.max(1, ...v.map((x) => x[1]));
  const sz = (n: number) => Math.round(42 + 74 * Math.sqrt(n / mx));
  const [a, b, c] = v.map((x) => sz(x[1]));
  const P = [[0, 150 - a - 12], [a * 0.82, 150 - b - 30], [a * 0.82 + b * 0.78, 150 - c - 4]];
  const none = v.every((x) => !x[1]);
  return (
    <Card>
      <Head lab="What you kept · this month">
        <Go to="My words" onClick={() => acts.go("words")} />
      </Head>
      <div className="kh-bub">
        {v.map(([l, n, col, fn, what], i) => {
          const d = [a, b, c][i];
          return (
            <button type="button" key={l} style={{ width: d, height: d, left: P[i][0], top: P[i][1], background: col, fontSize: d < 64 ? 15 : 20 }} onClick={fn} data-tip={`${n} ${what} this month`} aria-label={`${n} ${l}: open`}>
              {n}
            </button>
          );
        })}
        {none && <span className="kh-bubnote">Highlights, notes and words you look up this month show here</span>}
      </div>
      <div className="kh-legend" style={{ flexWrap: "wrap" }}>
        <span><Dot c="#b79cff" /> Highlights</span>
        <span><Dot c="#59dde6" /> Words looked up</span>
        <span><Dot c="#ff8a6b" /> Notes</span>
      </div>
    </Card>
  );
}

function Mini({ v, hi }: { v: number[]; hi: number }) {
  const mx = Math.max(1, ...v);
  return (
    <div className="kh-mini" aria-hidden="true">
      {v.map((x, i) => (
        <i key={i} className={i === hi ? "hi" : ""} style={{ height: 4 + (x / mx) * 22 }} />
      ))}
    </div>
  );
}

/** Shelf's side rail: today against the goal, then the period's figures one per line. */
export function Rail() {
  const { h, per, goal, ck, acts } = useHomeCtx();
  const q = periodView(h, per), s2 = second(q);
  const read = Math.round(h.goal.todaySeconds / 60), p = Math.min(1, read / Math.max(1, goal));
  const sp = q.split, tot = sp.pc + sp.dev, a = tot ? Math.round((sp.pc / tot) * 100) : 100;
  const avg = per === "week" ? h.week.avgSittingSeconds : sp.sittings ? tot / sp.sittings : 0;
  const t = h.todayDetail, l7 = last7(h);
  return (
    <Card>
      <div className="kh-ch">
        <span className="kh-lab">Today and {q.name}</span>
        <GoalPick cls="kh-bchip" label={`Goal ${goal} min`} />
      </div>
      <div className="kh-railring">
        <div className="kh-rc" {...press(() => acts.day(h.today))} data-tip="Today in your Journal">
          <Ring pct={p} size={120} sw={12} col="var(--kh-lime)" />
          <div><b>{read} m</b><span>of {goal} min</span></div>
        </div>
        <div>
          <div className="kh-rhead">{p >= 1 ? "Goal met today" : `${goal - read} minutes to your goal`}</div>
          <div className="kh-mute kh-rsub">{t.sittings.length ? `${t.sittings.length} ${plural(t.sittings.length, "sitting")}${t.firstAt ? ` · first page ${clock(t.firstAt)}` : ""}` : "nothing read yet today"}</div>
        </div>
      </div>
      <div className="kh-rlines">
        <div className="kh-rline">
          <div><b><CountUp key={ck} id={`time-${per}`} value={q.seconds / 60} f="hm" /></b><span>read {q.name}{q.change && <> · <span className={q.change.up ? "kh-up" : "kh-down"}>{q.change.text.split(" ")[0]}</span></>}</span></div>
          <Mini v={q.spark} hi={q.hi} />
        </div>
        <div className="kh-rline">
          <div><b><CountUp key={ck} id={`second-${per}`} value={s2.v} /></b><span>pages {q.name}{q.pagesChange && <> · <span className={q.pagesChange.up ? "kh-up" : "kh-down"}>{q.pagesChange.text.split(" ")[0]}</span></>}</span></div>
          {q.pagesSpark ? <Mini v={q.pagesSpark} hi={q.pagesSpark.length - 1} /> : <span className="kh-mono kh-mute kh-rnote">{q.daysRead} of {q.daysSoFar}<br />days read</span>}
        </div>
        <div className="kh-rline">
          <div><b><CountUp key={ck} id={`sittings-${sp.name}`} value={sp.sittings} /></b><span>sittings {sp.name}</span></div>
          <div className="kh-mono kh-mute kh-rnote">{sp.sittings ? hm(avg) : "–"}<br />a sitting</div>
        </div>
        <div className="kh-rline">
          <div><b><CountUp key={ck} id="streak" value={h.streak.days} /> {plural(h.streak.days, "day")}</b><span>streak · best {Math.max(h.streak.best, h.streak.days)}</span></div>
          <div className="kh-segs kh-segs7" data-tip="The last seven days">
            {l7.map((on, i) => <i key={i} style={{ background: on ? "var(--kh-lime)" : "var(--kh-faint)" }} />)}
          </div>
        </div>
        <div className="kh-rline">
          <div><b className="kh-b15">{tot ? `${a}% · ${100 - a}%` : "–"}</b><span>PC · phone {sp.name}</span></div>
          <div className="kh-split kh-split110">
            {a > 0 && <i style={{ width: `${a}%`, background: "var(--kh-pc)" }} />}
            {a < 100 && <i style={{ width: `${100 - a}%`, background: "var(--kh-ph)" }} />}
          </div>
        </div>
      </div>
    </Card>
  );
}
