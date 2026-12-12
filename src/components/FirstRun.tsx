// The first time Katana Desk opens (board round 2, firstrun.js): it asks how he'll read, then shows only the steps
// for what he picked (books on this PC, a Grimmory server, the phone, away from home) and a last "You're set";
// every step has a "How?" that opens a short guide (Guide.tsx). It shows only while the setting `setup.done` isn't
// set and there's nothing yet (no Local books, not signed in to Grimmory, no phone linked); anyone who already has a
// library gets `setup.done` quietly. `setup.done` = "0" shows it again (for testing).
import { invoke } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { api, grimmory } from "../lib/api";
import { codeLeft, type PeerStatus } from "../lib/devices";
import { localCount, plural } from "../lib/format";
import type { GuideId } from "../lib/guides";
import { useStore } from "../lib/store";
import { useHomePrefs } from "./home/prefs";
import { usePeer } from "./Devices";
import { useGuide } from "./Guide";
import "../styles/desk.css";

type Pick = "local" | "grim" | "phone" | "away";
const I = {
  folder: <path d="M2.5 5.5a1.5 1.5 0 0 1 1.5-1.5h3.6l1.7 2h6.7a1.5 1.5 0 0 1 1.5 1.5v7.5a1.5 1.5 0 0 1-1.5 1.5H4a1.5 1.5 0 0 1-1.5-1.5z" />,
  server: (
    <>
      <rect x="3" y="3" width="14" height="5.5" rx="1.5" />
      <rect x="3" y="11.5" width="14" height="5.5" rx="1.5" />
      <path d="M6 5.8h.01M6 14.3h.01" />
    </>
  ),
  phone: (
    <>
      <rect x="5.5" y="2" width="9" height="16" rx="2.2" />
      <path d="M9 15h2" />
    </>
  ),
  away: (
    <>
      <circle cx="10" cy="10" r="7.5" />
      <path d="M2.5 10h15M10 2.5c2.2 2.2 3.2 4.8 3.2 7.5s-1 5.3-3.2 7.5c-2.2-2.2-3.2-4.8-3.2-7.5s1-5.3 3.2-7.5z" />
    </>
  ),
};
const Ico = ({ d, w = 20 }: { d: ReactNode; w?: number }) => (
  <svg width={w} height={w} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
    {d}
  </svg>
);
const OPTS: [Pick, ReactNode, string, string][] = [
  ["local", I.folder, "Books on this PC", "A folder of EPUB, PDF, CBZ, CBR, MOBI or DjVu files."],
  ["grim", I.server, "A Grimmory server", "Your own book server, at home or online."],
  ["phone", I.phone, "On my phone too", "Katana on your phone reads from this PC on the same Wi-Fi."],
  ["away", I.away, "Away from home", "Reach this PC from anywhere. Needs Tailscale (free)."],
];

/** Whether to show it: decided once, when the library has loaded. */
function useFirstRun(): [boolean, () => void] {
  const loaded = useStore((s) => s.loaded);
  const [show, setShow] = useState(false);
  const asked = useRef(false);
  useEffect(() => {
    if (!loaded || asked.current) return;
    asked.current = true;
    (async () => {
      const done = await api.getSetting("setup.done").catch(() => "1");
      if (done === "1") return;
      if (done !== "0") {
        const s = useStore.getState();
        const g = await grimmory.status().catch(() => null);
        const peer = await invoke<PeerStatus>("peer_status").catch(() => null);
        if (s.books.length || s.folders.length || g?.signedIn || peer?.devices.length) {
          api.setSetting("setup.done", "1").catch(() => {});
          return;
        }
      }
      setShow(true);
    })();
  }, [loaded]);
  return [show, () => setShow(false)];
}

export function FirstRun() {
  const [show, hide] = useFirstRun();
  if (!show) return null;
  return <Setup onDone={hide} />;
}

function Setup({ onDone }: { onDone: () => void }) {
  const colour = useHomePrefs((p) => p.colour);
  const guide = useGuide((g) => g.show);
  const [step, setStep] = useState(0);
  const [picks, setPicks] = useState<Set<Pick>>(new Set(["local", "phone"]));
  const steps: ("start" | Pick | "done")[] = ["start", ...OPTS.map((o) => o[0]).filter((k) => picks.has(k)), "done"];
  const k = steps[Math.min(step, steps.length - 1)];
  const n = steps.length;
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    body.current?.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
  }, [k]);

  // what each step found, kept while he goes back and forth
  const [folder, setFolder] = useState<string | null>(null);
  const [grim, setGrim] = useState<{ url: string; user: string; password: string; state: "idle" | "wait" | "ok"; error: string | null }>({
    url: "",
    user: "",
    password: "",
    state: "idle",
    error: null,
  });
  const [linked, setLinked] = useState<string | null>(null);

  const next = () => setStep((s) => Math.min(s + 1, n - 1));
  const back = () => setStep((s) => Math.max(0, s - 1));
  const finish = () => {
    api.setSetting("setup.done", "1").catch(() => {});
    useStore.getState().go("home");
    onDone();
  };
  const How = ({ id, children = "How?" }: { id: GuideId; children?: ReactNode }) => (
    <button type="button" className="kd-how2" onClick={() => guide(id)}>
      {children}
    </button>
  );
  const Foot = ({ label = "Next", onNext = next, disabled = false }: { label?: string; onNext?: () => void; disabled?: boolean }) => (
    <div className="kd-frfoot">
      <span className="kd-frst">
        Step {step + 1} of {n}
      </span>
      {step > 0 && (
        <button type="button" className="kd-frbtn gh" onClick={back}>
          Back
        </button>
      )}
      <button type="button" className="kd-frbtn" disabled={disabled} onClick={onNext}>
        {label}
      </button>
    </div>
  );

  let view: ReactNode = null;
  if (k === "start")
    view = (
      <>
        <h2 tabIndex={-1}>Welcome to Katana</h2>
        <p className="kd-sub">How will you read? Pick all that fit. You can change any of it later in Settings.</p>
        <div className="kd-opts">
          {OPTS.map(([id, ic, t, s]) => (
            <button
              type="button"
              key={id}
              className="kd-opt"
              aria-pressed={picks.has(id)}
              onClick={() =>
                setPicks((p) => {
                  const x = new Set(p);
                  if (x.has(id)) x.delete(id);
                  else x.add(id);
                  return x;
                })
              }
            >
              <span className="ic">
                <Ico d={ic} />
              </span>
              <span>
                <b>{t}</b>
                <small>{s}</small>
              </span>
              <span className="ck">{picks.has(id) ? "✓" : ""}</span>
            </button>
          ))}
        </div>
        <Foot disabled={!picks.size} />
      </>
    );
  if (k === "local") view = <LocalStep folder={folder} setFolder={setFolder} how={<How id="local" />} foot={<Foot disabled={!folder} />} />;
  if (k === "grim")
    view = (
      <GrimStep
        v={grim}
        set={setGrim}
        how={<How id="grimmory" />}
        foot={(connect) => (grim.state === "ok" ? <Foot /> : <Foot label="Connect" onNext={connect} disabled={grim.state === "wait" || !grim.url.trim()} />)}
      />
    );
  if (k === "phone") view = <PhoneStep linked={linked} setLinked={setLinked} how={<How id="phone" />} foot={<Foot label={linked ? "Next" : "Skip for now"} />} />;
  if (k === "away")
    view = (
      <>
        <h2 tabIndex={-1}>Read away from home</h2>
        <p className="kd-sub">When your phone isn't on your home Wi-Fi, it reaches this PC through Tailscale.</p>
        <div className="kd-ok todo">
          <i />
          <span>
            <b>Tailscale on this PC</b>
            <small>Free for personal use, from tailscale.com. Katana uses it by itself.</small>
          </span>
        </div>
        <div className="kd-ok todo">
          <i />
          <span>
            <b>Tailscale on your phone</b>
            <small>Same account as this PC. Nothing to type in Katana.</small>
          </span>
        </div>
        <How id="tailscale">How? And do I need it?</How>
        <Foot />
      </>
    );
  if (k === "done")
    view = (
      <>
        <h2 tabIndex={-1}>You're set</h2>
        <p className="kd-sub">Change any of this later in Settings.</p>
        <DoneList picks={picks} folder={folder} grim={grim.state === "ok" ? grim.user || grim.url : null} linked={linked} />
        <Foot label="Open Katana" onNext={finish} />
      </>
    );

  return createPortal(
    <div className="kh kd-frwrap" data-col={colour} role="dialog" aria-modal="true" aria-label="Set up Katana">
      <div className="kd-frbody" ref={body}>
        <div className="kd-frdots" aria-hidden="true">
          {steps.map((_, i) => (
            <b key={i} className={i <= step ? "on" : ""} />
          ))}
        </div>
        {view}
      </div>
    </div>,
    document.body,
  );
}

function LocalStep({ folder, setFolder, how, foot }: { folder: string | null; setFolder: (f: string) => void; how: ReactNode; foot: ReactNode }) {
  const count = useStore((s) => localCount(s.books));
  const scan = useStore((s) => s.scan);
  const [err, setErr] = useState<string | null>(null);
  const choose = async () => {
    setErr(null);
    try {
      const dir = await openDialog({ directory: true, multiple: false, title: "The folder that holds your books" });
      if (typeof dir !== "string") return;
      await api.addPaths([dir]);
      setFolder(dir);
    } catch (e) {
      setErr(String(e));
    }
  };
  return (
    <>
      <h2 tabIndex={-1}>Where are your books?</h2>
      <p className="kd-sub">Pick the folder that holds them. Katana reads it in the background and keeps up when you add more.</p>
      <label className="kd-field">
        <span>Folder</span>
        <div className="kd-in">
          <input value={folder ?? ""} placeholder="No folder yet" readOnly title={folder ?? undefined} />
          <button type="button" className="kd-frbtn" onClick={choose}>
            {folder ? "Another folder" : "Choose folder"}
          </button>
        </div>
      </label>
      {err && <div className="kd-err">{err}</div>}
      {folder &&
        (scan?.scanning ? (
          <div className="kd-ok wait">
            <i />
            <span>
              <b>Reading your books…</b>
              <small>{scan.total ? `${scan.done.toLocaleString("en-US")} of ${scan.total.toLocaleString("en-US")}` : folder}</small>
            </span>
          </div>
        ) : (
          <div className="kd-ok">
            <i>✓</i>
            <span>
              <b>{count ? `${plural(count, "book")} found` : "No books found yet"}</b>
              <small>{count ? `in ${folder} · covers come in the background` : `${folder}: EPUB, PDF, CBZ, CBR, MOBI and DjVu files show here`}</small>
            </span>
          </div>
        ))}
      {how}
      {foot}
    </>
  );
}

type GrimV = { url: string; user: string; password: string; state: "idle" | "wait" | "ok"; error: string | null };
function GrimStep({ v, set, how, foot }: { v: GrimV; set: (f: (v: GrimV) => GrimV) => void; how: ReactNode; foot: (connect: () => void) => ReactNode }) {
  const setG = useStore((s) => s.setG);
  const connect = async () => {
    set((x) => ({ ...x, state: "wait", error: null }));
    try {
      const st = await grimmory.signIn(v.url.trim(), v.user.trim(), v.password);
      setG(st);
      set((x) => ({ ...x, password: "", state: st.signedIn ? "ok" : "idle", error: st.signedIn ? null : st.lastError ?? "Not signed in" }));
    } catch (e) {
      set((x) => ({ ...x, state: "idle", error: String(e) }));
    }
  };
  const field = (key: "url" | "user" | "password", label: string, ph: string, type = "text") => (
    <label className="kd-field">
      <span>{label}</span>
      <div className="kd-in">
        <input
          type={type}
          value={v[key]}
          placeholder={ph}
          spellCheck={false}
          disabled={v.state !== "idle"}
          onChange={(e) => {
            const val = e.target.value;
            set((x) => ({ ...x, [key]: val }));
          }}
          onKeyDown={(e) => e.key === "Enter" && v.url.trim() && connect()}
        />
      </div>
    </label>
  );
  return (
    <>
      <h2 tabIndex={-1}>Your Grimmory server</h2>
      <p className="kd-sub">Katana shows its books beside yours and keeps your place in step with it.</p>
      {field("url", "Address", "http://192.168.1.20:6060")}
      <div className="kd-two">
        {field("user", "Username", "you")}
        {field("password", "Password", "", "password")}
      </div>
      {v.state === "ok" ? (
        <div className="kd-ok">
          <i>✓</i>
          <span>
            <b>Connected</b>
            <small>Signed in{v.user ? ` as ${v.user}` : ""}. Its books come in the background.</small>
          </span>
        </div>
      ) : v.state === "wait" ? (
        <div className="kd-ok wait">
          <i />
          <span>
            <b>Checking the server…</b>
          </span>
        </div>
      ) : (
        v.error && <div className="kd-err">{v.error}</div>
      )}
      {how}
      {foot(connect)}
    </>
  );
}

function PhoneStep({ linked, setLinked, how, foot }: { linked: string | null; setLinked: (n: string) => void; how: ReactNode; foot: ReactNode }) {
  const st = usePeer((s) => s.st);
  const [now, setNow] = useState(Date.now());
  const [err, setErr] = useState<string | null>(null);
  const before = useRef<Set<string> | null>(null);
  const ask = () => {
    setErr(null);
    invoke<PeerStatus>("peer_pair_open")
      .then((s) => {
        usePeer.setState({ st: s });
        if (!before.current) before.current = new Set(s.devices.map((d) => d.deviceId));
      })
      .catch((e) => setErr(String(e)));
  };
  useEffect(() => {
    if (!linked) ask();
    usePeer.getState().load();
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(t);
      invoke<PeerStatus>("peer_pair_close")
        .then((s) => usePeer.setState({ st: s }))
        .catch(() => {});
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const fresh = st && before.current ? st.devices.find((d) => !before.current!.has(d.deviceId)) : null;
  useEffect(() => {
    if (fresh && !linked) setLinked(fresh.name);
  }, [fresh?.deviceId]); // eslint-disable-line react-hooks/exhaustive-deps
  const left = st?.code ? codeLeft(st.codeUntil, now) : null;
  return (
    <>
      <h2 tabIndex={-1}>Link your phone</h2>
      <p className="kd-sub">
        On the phone, open Katana, pick <b>Katana Desk on my PC</b> and type this code.
      </p>
      {linked ? null : left && st?.code ? (
        <>
          <div className="kd-code big" aria-label={`Code ${st.code.split("").join(" ")}`}>
            {st.code.split("").map((c, i) => (
              <i key={i}>{c}</i>
            ))}
          </div>
          <div className="kd-hint">
            Good for {left}
            {st.name ? ` · this PC is ${st.name}${st.address ? ` at ${st.address}` : ""} on this Wi-Fi` : ""}
          </div>
        </>
      ) : (
        <div className="kd-hint">
          {err ?? (st?.codeUntil ? "This code ran out." : "Making a code…")}{" "}
          {(err || st?.codeUntil) && (
            <button type="button" className="kd-how2" onClick={ask}>
              New code
            </button>
          )}
        </div>
      )}
      {linked ? (
        <div className="kd-ok">
          <i>✓</i>
          <span>
            <b>{linked} linked</b>
            <small>It now reads your books from this PC</small>
          </span>
        </div>
      ) : (
        <div className="kd-ok wait">
          <i />
          <span>
            <b>Waiting for your phone…</b>
            <small>Same Wi-Fi as this PC.</small>
          </span>
        </div>
      )}
      {how}
      {foot}
    </>
  );
}

function DoneList({ picks, folder, grim, linked }: { picks: Set<Pick>; folder: string | null; grim: string | null; linked: string | null }) {
  const count = useStore((s) => localCount(s.books));
  const rows: Record<Pick, [ReactNode, string, string, boolean]> = {
    local: [I.folder, "Your books", folder ? `${folder} · ${plural(count, "book")}` : "No folder chosen yet: Settings › Library", !!folder],
    grim: [I.server, "Grimmory", grim ? `Connected as ${grim}` : "Not connected yet: the Grimmory page", !!grim],
    phone: [I.phone, "Your phone", linked ? `${linked} linked` : "Link it any time: Devices › Link a device", !!linked],
    away: [I.away, "Away from home", "Tailscale on this PC and the phone, same account", false],
  };
  return (
    <div className="kd-frlist">
      {OPTS.filter(([id]) => picks.has(id)).map(([id]) => {
        const [ic, t, s, ok] = rows[id];
        return (
          <div key={id} className={`kd-ok${ok ? "" : " todo"}`}>
            <span className="ic">
              <Ico d={ic} />
            </span>
            <span>
              <b>{t}</b>
              <small>{s}</small>
            </span>
          </div>
        );
      })}
    </div>
  );
}
