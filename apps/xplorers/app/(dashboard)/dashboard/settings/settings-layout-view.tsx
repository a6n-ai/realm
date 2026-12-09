import type { ReactNode } from "react";
import { PageShell } from "@foundry/design-system";

export function SettingsLayoutView({ children }: { children: ReactNode }) {
  return <PageShell>{children}</PageShell>;
}
