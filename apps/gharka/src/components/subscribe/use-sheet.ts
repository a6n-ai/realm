import { useState } from "react";

/** Keeps a sheet mounted after closing so it can slide out. `turn` is its key, so every opening starts fresh. */
export function useSheet<T = true>() {
  const [state, setState] = useState<{ open: boolean; turn: number; value?: T }>({ open: false, turn: 0 });
  return {
    ...state,
    show: (value: T) => setState((s) => ({ open: true, turn: s.turn + 1, value })),
    hide: () => setState((s) => ({ ...s, open: false })),
  };
}
