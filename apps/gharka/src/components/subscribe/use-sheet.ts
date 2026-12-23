import { useState, useSyncExternalStore } from "react";

const wide = () => matchMedia("(min-width: 768px)");
const watchWidth = (changed: () => void) => {
  const query = wide();
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
};

/** Sheets rise from the bottom on a phone and dock on the right on a desktop, as in TiffinGrab. Correct from the first client render: the library picks its slide from it. */
export function useSheetSide() {
  return useSyncExternalStore(watchWidth, () => (wide().matches ? "right" : "bottom"), () => "bottom" as const);
}

/** Keeps a sheet mounted after closing so it can slide out. `turn` is its key, so every opening starts fresh. */
export function useSheet<T = true>() {
  const [state, setState] = useState<{ open: boolean; turn: number; value?: T }>({ open: false, turn: 0 });
  return {
    ...state,
    show: (value: T) => setState((s) => ({ open: true, turn: s.turn + 1, value })),
    hide: () => setState((s) => ({ ...s, open: false })),
  };
}
