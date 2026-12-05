// The note kinds (Idea, Inspiration, Interpretation, Question, Fact, Highlight and his own), one copy for the app:
// the Notes page, the Journal, Home's "What you kept" and the reader's highlight card all read it. Loaded once, and
// again after Edit kinds saves (setting `notes.kinds`, round3-build.md).
import { create } from "zustand";
import { listen } from "@tauri-apps/api/event";
import { useStore } from "../../lib/store";
import { DEFAULT_KINDS, kindOf, notes, type Kind } from "../../lib/notes";

type KindsState = { kinds: Kind[]; loaded: boolean; load: () => Promise<void>; save: (k: Kind[]) => Promise<void> };
export const useKinds = create<KindsState>((set) => ({
  kinds: DEFAULT_KINDS,
  loaded: false,
  load: async () => {
    try {
      set({ kinds: await notes.kinds(), loaded: true });
    } catch {
      set({ loaded: true });
    }
  },
  save: async (k) => {
    await notes.setKinds(k);
    set({ kinds: k });
  },
}));

let asked = false;
/** The kinds, loaded the first time anything asks. */
export function useKindList(): Kind[] {
  const kinds = useKinds((s) => s.kinds);
  if (!asked) {
    asked = true;
    queueMicrotask(() => useKinds.getState().load());
  }
  return kinds;
}
export const kindFrom = (kinds: Kind[], id: string | null | undefined) => kindOf(kinds, id || "hl");

// how many cards there are, for the sidebar's Notes row: the books' counts added up (`notes_books`, one row a book),
// again when notes change, when the library changes and when a book closes
type CountState = { n: number | null; load: () => void };
export const useNotesCount = create<CountState>((set) => ({
  n: null,
  load: () => {
    notes
      .books()
      .then((b) => set({ n: b.reduce((a, x) => a + x.count, 0) }))
      .catch(() => {});
  },
}));
let counting = false;
export function useNoteCount(): number | null {
  const n = useNotesCount((s) => s.n);
  if (!counting) {
    counting = true;
    queueMicrotask(() => {
      const again = () => useNotesCount.getState().load();
      again();
      let t = 0;
      const soon = () => {
        clearTimeout(t);
        t = window.setTimeout(again, 800);
      };
      listen("notes-changed", soon);
      listen("library-changed", soon);
      let was = useStore.getState().readingId;
      useStore.subscribe((s) => {
        if (was != null && s.readingId == null) setTimeout(again, 300);
        was = s.readingId;
      });
    });
  }
  return n;
}
