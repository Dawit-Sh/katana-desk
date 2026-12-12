// The sidebar's Devices (board round 2: sidebar() "DEVICES" and deviceSheet()): This PC, the phones linked to it
// with a green dot while they're in step, and "Link a device"; each opens its sheet. The sheets live in one store so
// the narrow window's rail can open them too (its "Devices" item opens the list). Data: `peer_status` (and the
// `peer-changed` / `peer-sync` events), this week's figures from `home_dashboard`.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getVersion } from "@tauri-apps/api/app";
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { api } from "../lib/api";
import { agoLabel, codeLeft, deviceLine, hmShort, isOnline, lastSeen, shortDay, sideWeek, type PeerDevice, type PeerStatus } from "../lib/devices";
import type { HomeDash } from "../lib/home";
import { useStore } from "../lib/store";
import { useGuide } from "./Guide";
import { Veil } from "./notes/sheets";
import "../styles/desk.css";

/** "list" (the rail's), "add", "pc", or a phone's deviceId. */
type SheetId = string;
type PeerState = { st: PeerStatus | null; sheet: SheetId | null; load: () => void; show: (s: SheetId | null) => void };
export const usePeer = create<PeerState>((set) => ({
  st: null,
  sheet: null,
  load: () => {
    invoke<PeerStatus>("peer_status")
      .then((st) => set({ st }))
      .catch(() => {});
  },
  show: (sheet) => set({ sheet }),
}));

let wired = false;
/** `peer_status`, kept fresh by Katana's own events. */
export function usePeerStatus() {
  useEffect(() => {
    if (wired) return;
    wired = true;
    const again = () => usePeer.getState().load();
    again();
    listen("peer-changed", again);
    listen("peer-sync", again);
  }, []);
  return usePeer((s) => s.st);
}

/** The time now, again every `ms` while the window shows (for "2 min ago" and the code's countdown). */
function useNow(ms: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => document.visibilityState === "visible" && setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export const DEVICON = {
  pc: (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
      <rect x="1.5" y="2.5" width="13" height="8.5" rx="1.5" />
      <path d="M6 14h4M8 11v3" />
    </svg>
  ),
  phone: (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="1.5" width="8" height="13" rx="2" />
      <path d="M7 12.3h2" />
    </svg>
  ),
  plus: (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
      <path d="M8 3v10M3 8h10" />
    </svg>
  ),
};

/** The rows: This PC, each linked phone, Link a device. `compact` drops the second lines (a short window). */
export function DeviceRows({ compact = false }: { compact?: boolean }) {
  const st = usePeerStatus();
  const show = usePeer((s) => s.show);
  const now = useNow(30_000);
  return (
    <>
      <button type="button" className="kd-dev" onClick={() => show("pc")} title="This PC: what's read here and how phones reach it">
        {DEVICON.pc}
        <span>
          <b>This PC</b>
          {!compact && <small>{st?.name ? `${st.name} · Katana Desk` : "Katana Desk"}</small>}
        </span>
        {st?.running ? <i className="kd-on" title="Sync on this Wi-Fi is on" /> : <i className="kd-off" title="Sync on this Wi-Fi is off" />}
      </button>
      {st?.devices.map((d) => {
        const on = isOnline(st, d, now);
        return (
          <button type="button" key={d.deviceId} className="kd-dev" onClick={() => show(d.deviceId)} title={`${d.name}: ${deviceLine(st, d, now)}`}>
            {DEVICON.phone}
            <span>
              <b>{d.name}</b>
              {!compact && <small>{deviceLine(st, d, now)}</small>}
            </span>
            {on ? <i className="kd-on" title="Online" /> : <i className="kd-off" title="Not in step lately" />}
          </button>
        );
      })}
      <button type="button" className="kd-dev kd-link" onClick={() => show("add")} title="Show a code to type in Katana on your phone">
        {DEVICON.plus}
        <span>Link a device</span>
      </button>
    </>
  );
}

/** All of it as one row, for a very short window: it opens the list. */
export function DevicesOne() {
  const st = usePeerStatus();
  const show = usePeer((s) => s.show);
  const now = useNow(30_000);
  const n = st?.devices.length ?? 0;
  const on = !!st?.devices.some((d) => isOnline(st, d, now));
  return (
    <button type="button" className="kd-dev" onClick={() => show("list")} title="This PC and the devices linked to it">
      {DEVICON.pc}
      <span>
        <b>{n ? `This PC and ${n} more` : "This PC"}</b>
      </span>
      {on ? <i className="kd-on" title="A phone is in step" /> : <i className="kd-off" />}
    </button>
  );
}

/** The open device sheet, wherever it was opened from (App's overlays). */
export function DeviceSheetHost() {
  const sheet = usePeer((s) => s.sheet);
  const show = usePeer((s) => s.show);
  const st = usePeerStatus();
  if (!sheet) return null;
  const close = () => show(null);
  if (sheet === "add") return <LinkSheet onClose={close} />;
  if (sheet === "pc") return <PcSheet st={st} onClose={close} />;
  if (sheet === "list")
    return (
      <Veil label="Your devices" onClose={close} className="kd-sheet" back="devices">
        <div className="kh-lab">Devices</div>
        <h3>Your devices</h3>
        <div className="kd-list">
          <DeviceRows />
        </div>
      </Veil>
    );
  const d = st?.devices.find((x) => x.deviceId === sheet);
  if (!st || !d) return null;
  return <PhoneSheet st={st} d={d} onClose={close} />;
}

/** This week's figures, loaded when a sheet opens. */
function useWeek() {
  const [h, setH] = useState<HomeDash | null>(null);
  useEffect(() => {
    let live = true;
    api
      .homeDashboard()
      .then((x) => live && setH(x))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return h;
}

function Figures({ items }: { items: [string, string][] }) {
  return (
    <div className="kd-grid">
      {items.map(([b, s]) => (
        <div key={s}>
          <b>{b}</b>
          <span>{s}</span>
        </div>
      ))}
    </div>
  );
}

function LinkSheet({ onClose }: { onClose: () => void }) {
  const st = usePeerStatus();
  const guide = useGuide((g) => g.show);
  const now = useNow(1000);
  const [err, setErr] = useState<string | null>(null);
  const before = useRef<Set<string> | null>(null);
  const ask = () => {
    setErr(null);
    invoke<PeerStatus>("peer_pair_open")
      .then((s) => {
        usePeer.setState({ st: s });
        if (!before.current) before.current = new Set(s.devices.map((d) => d.deviceId));
        if (s.error) setErr(s.error);
      })
      .catch((e) => setErr(String(e)));
  };
  useEffect(() => {
    ask();
    // the code only lives while this sheet is open
    return () => {
      invoke<PeerStatus>("peer_pair_close")
        .then((s) => usePeer.setState({ st: s }))
        .catch(() => {});
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const left = st?.code ? codeLeft(st.codeUntil, now) : null;
  const linked = st && before.current ? st.devices.find((d) => !before.current!.has(d.deviceId)) ?? null : null;
  return (
    <Veil label="Link a device" onClose={onClose} className="kd-sheet" back="devices">
      <div className="kh-lab">Devices</div>
      <h3>Link a device</h3>
      <div className="kh-mute">Katana on your phone or tablet reads your books from this PC and keeps your place in step.</div>
      <ol className="kd-steps">
        <li>
          <span>
            Open Katana on the phone and pick <b>Katana Desk on my PC</b>
            <small>First time: it asks. Later: Settings › Katana Desk.</small>
          </span>
        </li>
        <li>
          <span>
            {linked ? (
              <div className="kd-ok">
                <i>✓</i>
                <span>
                  <b>{linked.name} linked</b>
                  <small>It now reads your books from this PC</small>
                </span>
              </div>
            ) : (
              <>
                Type this code
                {left && st?.code ? (
                  <>
                    <div className="kd-code" aria-label={`Code ${st.code.split("").join(" ")}`}>
                      {st.code.split("").map((c, i) => (
                        <i key={i}>{c}</i>
                      ))}
                    </div>
                    <small>Good for {left}. Each code links one device.</small>
                  </>
                ) : err ? (
                  <small className="kd-err">
                    {err}{" "}
                    <button type="button" className="kh-bchip" onClick={ask}>
                      Try again
                    </button>
                  </small>
                ) : st?.codeUntil && !left ? (
                  <small>
                    This code ran out.{" "}
                    <button type="button" className="kh-bchip" onClick={ask}>
                      New code
                    </button>
                  </small>
                ) : (
                  <small>Making a code…</small>
                )}
              </>
            )}
          </span>
        </li>
        <li>
          <span>
            That's it on the same Wi-Fi: the phone finds this PC by itself
            <small>
              To read away from home too, put Tailscale on both (free) and sign in with the same account.{" "}
              <button type="button" className="kh-bchip kd-how" onClick={() => guide("tailscale")}>
                How?
              </button>
            </small>
          </span>
        </li>
      </ol>
    </Veil>
  );
}

function PcSheet({ st, onClose }: { st: PeerStatus | null; onClose: () => void }) {
  const h = useWeek();
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    getVersion()
      .then((v) => setVersion(v.replace(/\.0$/, "")))
      .catch(() => {});
  }, []);
  const w = sideWeek(h, "pc");
  const n = st?.devices.length ?? 0;
  const line = [`Katana Desk${version ? ` ${version}` : ""}`, h ? h.libraryPath ?? "no Local folder yet" : null, st ? `sync on this Wi-Fi is ${st.running ? "on" : "off"}` : null]
    .filter(Boolean)
    .join(" · ");
  return (
    <Veil label="This PC" onClose={onClose} className="kd-sheet" back="devices">
      <div className="kh-lab">This PC</div>
      <h3>{st?.name || "This PC"}</h3>
      <div className="kh-mute">{line}</div>
      <Figures
        items={[
          [hmShort(w.seconds), "read here this week"],
          [String(w.sittings), w.sittings === 1 ? "sitting" : "sittings"],
          [String(n), n === 1 ? "device linked" : "devices linked"],
        ]}
      />
      <div className="kh-mute kd-foot">
        {st?.running && st.address
          ? `Reached at ${st.address} on this Wi-Fi.`
          : st?.enabled && st.error
            ? st.error
            : "Phones reach this PC once sync on this Wi-Fi is on. Link a device turns it on."}
      </div>
    </Veil>
  );
}

function PhoneSheet({ st, d, onClose }: { st: PeerStatus; d: PeerDevice; onClose: () => void }) {
  const h = useWeek();
  const now = useNow(30_000);
  const books = useStore((s) => s.books);
  const showBook = useStore((s) => s.showBook);
  const [asking, setAsking] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const w = sideWeek(h, "device");
  const many = st.devices.length > 1;
  const seen = lastSeen(st, d);
  const when = st.syncing.some((s) => s.deviceId === d.deviceId) ? "in step now" : seen ? `in step ${agoLabel(seen, now)}` : "not in step yet";
  const titled = w.books.map((id) => books.find((b) => b.id === id)).filter((b): b is NonNullable<typeof b> => !!b);
  const unlink = () =>
    invoke<PeerStatus>("peer_forget", { deviceId: d.deviceId })
      .then((s) => {
        usePeer.setState({ st: s, sheet: null });
      })
      .catch((e) => setErr(String(e)));
  return (
    <Veil label={d.name} onClose={onClose} className="kd-sheet" back="devices">
      <div className="kh-lab">Phone</div>
      <h3>{d.name}</h3>
      <div className="kh-mute">
        Linked {shortDay(d.pairedAt, now)} · {when}
      </div>
      <Figures
        items={[
          [hmShort(w.seconds), many ? "read on your phones this week" : "read on it this week"],
          [String(w.sittings), w.sittings === 1 ? "sitting" : "sittings"],
          [String(w.books.length), w.books.length === 1 ? "book read on it" : "books read on it"],
        ]}
      />
      <div className="kh-lab kd-lab">Read on {many ? "your phones" : "it"} this week</div>
      {titled.length ? (
        <div className="kd-chips">
          {titled.map((b) => (
            <button
              type="button"
              key={b.id}
              className="kh-bchip"
              title={`${b.title}: its page`}
              onClick={() => {
                onClose();
                showBook(b.id);
              }}
            >
              {b.title}
            </button>
          ))}
        </div>
      ) : (
        <div className="kh-mute">Nothing read on {many ? "your phones" : "it"} this week yet.</div>
      )}
      {asking ? (
        <div className="kn-ask">
          <span>
            Unlink <b>{d.name}</b>? Its books stay on the phone. It can't sync with this PC until you link it again.
          </span>
          {err && <span className="kd-err">{err}</span>}
          <div className="kd-acts">
            <button type="button" className="kh-open" onClick={unlink}>
              Unlink
            </button>
            <button type="button" className="kh-ghost" onClick={() => setAsking(false)}>
              Keep it
            </button>
          </div>
        </div>
      ) : (
        <div className="kd-acts">
          <button type="button" className="kh-ghost" onClick={() => setAsking(true)} title={`Asks, then unlinks ${d.name} (its books stay on the phone)`}>
            Unlink
          </button>
        </div>
      )}
    </Veil>
  );
}
