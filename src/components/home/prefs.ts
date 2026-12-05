// Home's layout, colour and period, kept between visits (layout and colour as settings `home.layout`, `home.colour`;
// the pie's Books | Space as `home.pie`).
// The Notes and Journal pages and their sheets wear the same colour.
import { create } from "zustand";
import { api } from "../../lib/api";
import { isColour, isLayout, type Colour, type Layout, type Period } from "../../lib/home";

export type PieMode = "books" | "space";
type Prefs = { layout: Layout; colour: Colour; per: Period; pie: PieMode; set: (p: Partial<Pick<Prefs, "layout" | "colour" | "per" | "pie">>) => void };
export const useHomePrefs = create<Prefs>((set) => ({
  layout: "overview",
  colour: "lime",
  per: "week",
  pie: "books",
  set: (p) => {
    set(p);
    if (p.layout) api.setSetting("home.layout", p.layout).catch(() => {});
    if (p.colour) api.setSetting("home.colour", p.colour).catch(() => {});
    if (p.pie) api.setSetting("home.pie", p.pie).catch(() => {});
  },
}));
Promise.all([api.getSetting("home.layout").catch(() => null), api.getSetting("home.colour").catch(() => null), api.getSetting("home.pie").catch(() => null)]).then(([l, c, pie]) =>
  useHomePrefs.setState({ ...(isLayout(l) ? { layout: l } : {}), ...(isColour(c) ? { colour: c } : {}), ...(pie === "books" || pie === "space" ? { pie } : {}) }),
);
