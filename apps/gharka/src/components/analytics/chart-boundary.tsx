import { LoadFailed } from "@foundry/ui/load-failed";
import { CatchBoundary } from "@tanstack/react-router";
import { InboxIcon } from "lucide-react";
import type { ReactNode } from "react";
import { EmptyState } from "../page/empty-state";

export function ChartEmpty({ message = "Nothing in this range." }: { message?: string }) {
  return <EmptyState icon={InboxIcon} title={message} />;
}

export const ChartBoundary = ({ children }: { children: ReactNode }) => (
  <CatchBoundary getResetKey={() => "card"} errorComponent={({ reset }) => <LoadFailed message="Could not load this card." onRetry={reset} />}>
    {children}
  </CatchBoundary>
);
