// A "How?" guide (board firstrun.js openTut): a small sheet over everything, opened from the first-run setup and
// from the Devices sheets. One at a time; Escape, ✕, "Got it" and Back close it.
import { create } from "zustand";
import { GUIDES, type GuideId } from "../lib/guides";
import { Veil } from "./notes/sheets";
import "../styles/desk.css";

export const useGuide = create<{ id: GuideId | null; show: (id: GuideId) => void; close: () => void }>((set) => ({
  id: null,
  show: (id) => set({ id }),
  close: () => set({ id: null }),
}));

export function GuideSheet() {
  const id = useGuide((g) => g.id);
  const close = useGuide((g) => g.close);
  if (!id) return null;
  const g = GUIDES[id];
  return (
    <Veil label={g.h} onClose={close} className="kd-tut" back="guide">
      <div className="kh-lab">How to</div>
      <h3>{g.h}</h3>
      {g.need && (
        <div className="kd-need">
          <b>{g.need[0]}</b>
          {g.need[1]}
        </div>
      )}
      <ol className="kd-steps">
        {g.steps.map(([a, b]) => (
          <li key={a}>
            <span>
              <b>{a}</b>
              <small>{b}</small>
            </span>
          </li>
        ))}
      </ol>
      <div className="kd-end">
        <button type="button" className="kh-open" onClick={close}>
          Got it
        </button>
      </div>
    </Veil>
  );
}
