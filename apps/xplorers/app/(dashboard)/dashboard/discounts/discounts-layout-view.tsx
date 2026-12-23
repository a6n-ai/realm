import type { ReactNode } from "react";
import { PageShell } from "@foundry/design-system";
import { DiscountsHeader } from "./discounts-header";

export function DiscountsLayoutView({ children }: { children: ReactNode }) {
  return (
    <PageShell>
      <DiscountsHeader />
      <div className="min-w-0">{children}</div>
    </PageShell>
  );
}
