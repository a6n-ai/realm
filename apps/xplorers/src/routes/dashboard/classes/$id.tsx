import { createFileRoute } from "@tanstack/react-router";
import { PageShell, SkeletonPageHeader, SkeletonTable } from "@foundry/design-system";
import { ClassEditView } from "@/app/(dashboard)/dashboard/classes/class-edit-view";
import { studioSearch } from "@/lib/studio/search";
import { loadEditClass } from "../../../lib/classes.fns";

export const Route = createFileRoute("/dashboard/classes/$id")({
  validateSearch: studioSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ params, deps }) => loadEditClass({ data: { id: params.id, search: deps } }),
  pendingComponent: () => (
    <PageShell>
      <SkeletonPageHeader />
      <SkeletonTable columns={4} />
    </PageShell>
  ),
  component: function EditClassPage() {
    return <ClassEditView {...Route.useLoaderData()} />;
  },
});
