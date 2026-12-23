import { createFileRoute } from "@tanstack/react-router";
import { PageShell, SkeletonPageHeader, SkeletonTable } from "@foundry/design-system";
import { ClassNewView } from "@/app/(dashboard)/dashboard/classes/class-new-view";
import { loadNewClass } from "../../../lib/classes.fns";

export const Route = createFileRoute("/dashboard/classes/new")({
  loader: () => loadNewClass(),
  pendingComponent: () => (
    <PageShell>
      <SkeletonPageHeader />
      <SkeletonTable columns={4} />
    </PageShell>
  ),
  component: function NewClassPage() {
    return <ClassNewView {...Route.useLoaderData()} />;
  },
});
