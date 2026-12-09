import { createFileRoute } from "@tanstack/react-router";
import { PageShell, SkeletonPageHeader, SkeletonTable } from "@foundry/design-system";
import { ErrorView } from "@/app/(dashboard)/dashboard/sessions/error-view";
import { SessionNewView } from "@/app/(dashboard)/dashboard/sessions/session-new-view";
import { loadNewSession } from "../../../lib/sessions.fns";

export const Route = createFileRoute("/dashboard/sessions/new")({
  validateSearch: (s: Record<string, unknown>) => ({
    date: typeof s.date === "string" ? s.date : undefined,
    class: typeof s.class === "string" ? s.class : undefined,
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadNewSession({ data: deps }),
  pendingComponent: () => (
    <PageShell>
      <SkeletonPageHeader />
      <SkeletonTable columns={4} />
    </PageShell>
  ),
  errorComponent: ErrorView,
  component: function NewSessionPage() {
    return <SessionNewView {...Route.useLoaderData()} />;
  },
});
