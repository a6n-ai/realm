import type { ReactNode } from "react";

export function DialogActions({ children }: { children: ReactNode }) {
  return <div className="grid w-full auto-cols-fr grid-flow-col gap-2">{children}</div>;
}
