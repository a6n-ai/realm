import type { ReactNode } from "react";

/** Dialog footer buttons at equal widths, Cancel left and the action right. The mobile drawer stacks them. */
export function DialogActions({ children }: { children: ReactNode }) {
  return <div className="grid w-full auto-cols-fr grid-flow-col gap-2">{children}</div>;
}
