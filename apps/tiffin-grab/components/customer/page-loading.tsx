import { PageHeader, Skeleton } from "@/components/kit";
import type { ComponentProps } from "react";

/** A customer page while its data loads: its own header, with grey blocks only where the data goes. The orb is for moving between domains. */
export function PageLoading({ header }: { header?: ComponentProps<typeof PageHeader> }) {
  return (
    <div role="status" aria-label="Loading" className="mx-auto w-full max-w-4xl space-y-6">
      {header ? <PageHeader {...header} /> : null}
      <Skeleton className="h-28 w-full rounded-2xl" />
      <Skeleton className="h-48 w-full rounded-2xl" />
    </div>
  );
}
