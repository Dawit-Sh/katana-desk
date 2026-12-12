// Light or dark: which themes are light (the rest are dark), and the title bar's sun/moon switch, which goes to the
// theme last used in the other tone (settings `theme.lastLight` / `theme.lastDark`), Paper and Graphite at first.
export const LIGHT_THEMES = new Set(["paper", "sepia", "detective"]);
export const THEME_IDS = ["graphite", "paper", "sepia", "oled", "contrast", "blueprint", "detective"] as const;

/** The theme showing: the chosen one, or Paper / Graphite after Windows when it follows Windows. */
export const shownTheme = (pref: string, systemDark: boolean) => (pref === "system" ? (systemDark ? "graphite" : "paper") : pref);

/** Where the switch goes from `theme`: the remembered theme of the other tone if it is one, else Paper / Graphite. */
export function flipTheme(theme: string, remembered: string | null): string {
  const toLight = !LIGHT_THEMES.has(theme);
  const ok = !!remembered && (THEME_IDS as readonly string[]).includes(remembered) && LIGHT_THEMES.has(remembered) === toLight;
  return ok ? (remembered as string) : toLight ? "paper" : "graphite";
}
