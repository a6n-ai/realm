import { createFileRoute } from "@tanstack/react-router";
import { PageShell, SkeletonPageHeader, SkeletonTable } from "@foundry/design-system";
import { ErrorView } from "@/app/(dashboard)/dashboard/sessions/error-view";
import { SessionDetailView } from "@/app/(dashboard)/dashboard/sessions/session-detail-view";
import { loadSession } from "../../../lib/sessions.fns";

export const Route = createFileRoute("/dashboard/sessions/$id")({
  loader: ({ params }) => loadSession({ data: params.id }),
  pendingComponent: () => (
    <PageShell>
      <SkeletonPageHeader />
      <SkeletonTable columns={4} />
    </PageShell>
  ),
  errorComponent: ErrorView,
  component: function SessionPage() {
    return <SessionDetailView {...Route.useLoaderData()} />;
  },
});
