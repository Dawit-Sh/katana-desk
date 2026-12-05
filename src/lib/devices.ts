// The sidebar's Devices (board round 2: "This PC", the phones linked to it, "Link a device") and their sheets:
// the words for when a phone was last in step, whether it counts as online, and this week's figures per side
// (this PC or the phones) out of `home_dashboard`. Pure, so tools/tests/devices.test.mjs can run it.
import type { HomeDash } from "./home.ts";

/** A device linked to this PC (`peer_status`). */
export type PeerDevice = { deviceId: string; name: string; pairedAt: number; seenAt: number | null };
/** A phone syncing now. */
export type PeerSyncNow = { deviceId: string; name: string; since: number; at: number };
/** `peer_status`, the parts the sidebar reads. */
export type PeerStatus = {
  enabled: boolean;
  running: boolean;
  error: string | null;
  port: number;
  name: string;
  address: string | null;
  code: string | null;
  codeUntil: number | null;
  devices: PeerDevice[];
  syncing: PeerSyncNow[];
  lastSync: { deviceId: string; at: number } | null;
};

/** A phone that synced in the last ten minutes (or is syncing now) counts as online. */
export const ONLINE_MS = 10 * 60_000;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "25 Nov" (with the year when it isn't this one). */
export function shortDay(ms: number, now = Date.now()): string {
  const d = new Date(ms), n = new Date(now);
  const s = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === n.getFullYear() ? s : `${s} ${d.getFullYear()}`;
}

/** "just now", "2 min ago", "3 h ago", "yesterday", "25 Nov". */
export function agoLabel(ms: number, now = Date.now()): string {
  const s = Math.max(0, now - ms) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  const d = new Date(ms), n = new Date(now);
  const midnight = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
  if (ms >= midnight || s < 6 * 3600) return `${Math.floor(s / 3600)} h ago`;
  if (ms >= midnight - 86_400_000) return "yesterday";
  return shortDay(d.getTime(), now);
}

/** When a device was last in step: its last sync's end if that's later than `seenAt`. */
export function lastSeen(st: Pick<PeerStatus, "lastSync">, d: PeerDevice): number | null {
  const l = st.lastSync && st.lastSync.deviceId === d.deviceId ? st.lastSync.at : null;
  return Math.max(l ?? 0, d.seenAt ?? 0) || null;
}

export function isOnline(st: Pick<PeerStatus, "lastSync" | "syncing">, d: PeerDevice, now = Date.now()): boolean {
  if (st.syncing.some((s) => s.deviceId === d.deviceId)) return true;
  const seen = lastSeen(st, d);
  return seen != null && now - seen < ONLINE_MS;
}

/** The sidebar's second line: "in step now", "in step · 2 min ago", "linked, not in step yet". */
export function deviceLine(st: Pick<PeerStatus, "lastSync" | "syncing">, d: PeerDevice, now = Date.now()): string {
  if (st.syncing.some((s) => s.deviceId === d.deviceId)) return "in step now";
  const seen = lastSeen(st, d);
  return seen ? `in step · ${agoLabel(seen, now)}` : "linked, not in step yet";
}

/** This week's reading on one side: this PC ("pc") or the linked devices ("device"). */
export type SideWeek = { seconds: number; sittings: number; books: number[] };
export function sideWeek(h: Pick<HomeDash, "week" | "weekSittings"> | null, side: "pc" | "device"): SideWeek {
  if (!h) return { seconds: 0, sittings: 0, books: [] };
  const days = new Set(h.week.days.map((d) => d[0]));
  const seconds = h.week.days.reduce((a, d) => a + (side === "pc" ? d[1] : d[2]), 0);
  let sittings = 0;
  const books: number[] = [];
  for (const [day, list] of h.weekSittings) {
    if (!days.has(day)) continue;
    for (const s of list) {
      if (s[2] !== side) continue;
      sittings++;
      if (s[3] != null && !books.includes(s[3])) books.push(s[3]);
    }
  }
  return { seconds, sittings, books };
}

/** "4 h 17 m", "38 m", "0 m". */
export function hmShort(seconds: number): string {
  const m = Math.round(seconds / 60);
  if (m < 60) return `${m} m`;
  return `${Math.floor(m / 60)} h ${m % 60} m`;
}

/** "4:58" left on a pairing code. */
export function codeLeft(until: number | null, now = Date.now()): string | null {
  if (!until) return null;
  const s = Math.round((until - now) / 1000);
  if (s <= 0) return null;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
