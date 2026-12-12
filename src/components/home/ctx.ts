// What every Home card reads: the dashboard's answer, the period picked, and the actions a click can take.
import { createContext, useContext } from "react";
import type { HomeDash, Period } from "../../lib/home";
import type { Page } from "../../lib/store";

export type HomeActs = {
  /** the book's page (the app's book sheet) */
  sheet: (id: number) => void;
  /** opens the book where it was left */
  open: (id: number, at?: string | null) => void;
  /** the Journal at a day */
  day: (day: string) => void;
  go: (page: Page) => void;
  settings: (section: string) => void;
  /** the word web's own page, at a book (and a word) */
  web: (bookId?: number | null, wordId?: number | null) => void;
};
export type HomeCtx = {
  h: HomeDash;
  per: Period;
  /** the daily goal in minutes (live: changes from the gauge land here at once) */
  goal: number;
  setGoal: (m: number) => void;
  /** the paired phone's name, or "phone" */
  phone: string;
  hasPhone: boolean;
  /** "D:\Books" when there's one folder, else "your library" */
  libName: string;
  /** a key that changes with the layout and period, so the count-ups count again */
  ck: string;
  acts: HomeActs;
};
export const Ctx = createContext<HomeCtx | null>(null);
export const useHomeCtx = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error("Home card outside Home");
  return c;
};
