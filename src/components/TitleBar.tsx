import { useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { api } from "../lib/api";
import icon from "../assets/katana-icon.svg";
import { BackButton } from "./BackBar";
import { useStore, type ThemePref } from "../lib/store";
import { LIGHT_THEMES, flipTheme, shownTheme } from "../lib/tone";

const win = getCurrentWindow();

/** Windows-shaped 46 px caption buttons. Holding the mouse on Maximise opens Windows' Snap layouts. */
export function CaptionButtons() {
  const [max, setMax] = useState(false);
  const timer = useRef<number>(0);
  useEffect(() => {
    const check = () => win.isMaximized().then(setMax);
    check();
    const un = win.onResized(check);
    return () => {
      un.then((f) => f());
    };
  }, []);
  return (
    <div className="caps">
      <button type="button" aria-label="Minimise" title="Minimise" onClick={() => win.minimize()}>
        <svg viewBox="0 0 10 10"><path d="M0 5.5h10" /></svg>
      </button>
      <button
        type="button"
        aria-label={max ? "Restore" : "Maximise"}
        title={max ? "Restore" : "Maximise"}
        onClick={() => {
          clearTimeout(timer.current);
          win.toggleMaximize();
        }}
        onMouseEnter={() => {
          timer.current = window.setTimeout(() => win.setFocus().then(() => api.snapOverlay()), 620);
        }}
        onMouseLeave={() => clearTimeout(timer.current)}
      >
        {max ? (
          <svg viewBox="0 0 10 10"><path d="M2.5 2.5V.5h7v7h-2" /><rect x=".5" y="2.5" width="7" height="7" rx="1" /></svg>
        ) : (
          <svg viewBox="0 0 10 10"><rect x=".5" y=".5" width="9" height="9" rx="1.5" /></svg>
        )}
      </button>
      <button type="button" className="close" aria-label="Close" title="Close" onClick={() => win.close()}>
        <svg viewBox="0 0 10 10"><path d="M.5.5l9 9M9.5.5l-9 9" /></svg>
      </button>
    </div>
  );
}

const SUN = (
  <svg viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
    <circle cx="9" cy="9" r="3.4" />
    <path d="M9 1.5v1.8M9 14.7v1.8M1.5 9h1.8M14.7 9h1.8M3.7 3.7l1.3 1.3M13 13l1.3 1.3M3.7 14.3 5 13M13 5l1.3-1.3" />
  </svg>
);
const MOON = (
  <svg viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
    <path d="M14.8 11.2A6.3 6.3 0 0 1 6.8 3.2a6.3 6.3 0 1 0 8 8z" />
  </svg>
);

/** The sun/moon switch (board round 2): light to the light theme last used, dark to the dark one. */
function ThemeSwitch() {
  const pref = useStore((s) => s.themePref);
  const setPref = useStore((s) => s.setThemePref);
  const [sysDark, setSysDark] = useState(() => window.matchMedia("(prefers-color-scheme: dark)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const f = () => setSysDark(mq.matches);
    mq.addEventListener("change", f);
    return () => mq.removeEventListener("change", f);
  }, []);
  const theme = shownTheme(pref, sysDark);
  const light = LIGHT_THEMES.has(theme);
  // the last theme of each tone, also when it's picked in Settings
  useEffect(() => {
    if (pref !== "system") api.setSetting(LIGHT_THEMES.has(pref) ? "theme.lastLight" : "theme.lastDark", pref).catch(() => {});
  }, [pref]);
  const flip = async () => {
    const was = await api.getSetting(light ? "theme.lastDark" : "theme.lastLight").catch(() => null);
    setPref(flipTheme(theme, was) as ThemePref);
  };
  return (
    <button type="button" className="tbi kd-thm" aria-label={light ? "Switch to dark" : "Switch to light"} title={light ? "Dark theme" : "Light theme"} onClick={flip}>
      {light ? MOON : SUN}
    </button>
  );
}

type Props = {
  onFold: () => void;
  foldIcon: string;
  foldLabel: string;
  query: string;
  setQuery: (q: string) => void;
  searchRef: React.RefObject<HTMLInputElement | null>;
};

export function TitleBar({ onFold, foldIcon, foldLabel, query, setQuery, searchRef }: Props) {
  // empty parts of the bar move the window; a double-click maximises (Tauri's drag region does both)
  return (
    <header className="tb" data-tauri-drag-region>
      <button type="button" className="tbi" aria-label={foldLabel} title={foldLabel} onClick={onFold}>
        <i className="ms">{foldIcon}</i>
      </button>
      <BackButton />
      <img className="appicon" src={icon} alt="" data-tauri-drag-region draggable={false} />
      <span className="appname" data-tauri-drag-region>
        Katana<em data-tauri-drag-region>刀</em>
      </span>
      <div className="grow" data-tauri-drag-region />
      <label className="search">
        <i className="ms">search</i>
        <input
          ref={searchRef}
          value={query}
          placeholder="Search your books"
          spellCheck={false}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setQuery("");
              e.currentTarget.blur();
            }
          }}
        />
        {query ? (
          <button type="button" className="clear" aria-label="Clear the search" onClick={() => setQuery("")}>
            <i className="ms">close</i>
          </button>
        ) : (
          <kbd>Ctrl K</kbd>
        )}
      </label>
      <div className="grow" data-tauri-drag-region />
      <ThemeSwitch />
      <CaptionButtons />
    </header>
  );
}
