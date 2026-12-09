import { PageShell, SkeletonPageHeader, SkeletonStatCards, SkeletonTable } from "@foundry/design-system";

// Shown while a dashboard page's loader runs, so a sidebar click paints at once instead of waiting for the data.
export function LoadingView() {
  return (
    <PageShell>
      <SkeletonPageHeader action />
      <SkeletonStatCards count={4} />
      <SkeletonTable columns={6} />
    </PageShell>
  );
}
