import { createFileRoute } from "@tanstack/react-router";
import { PageShell, SectionCard, SkeletonPageHeader } from "@foundry/design-system";
import { ClassesTableSkeleton } from "@/app/(dashboard)/dashboard/classes/classes-table";
import { ClassesView } from "@/app/(dashboard)/dashboard/classes/classes-view";
import { studioSearch } from "@/lib/studio/search";
import { loadClasses } from "../../../lib/classes.fns";

export const Route = createFileRoute("/dashboard/classes/")({
  validateSearch: studioSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadClasses({ data: deps }),
  pendingComponent: () => (
    <PageShell>
      <SkeletonPageHeader action />
      <SectionCard title="All classes">
        <ClassesTableSkeleton />
      </SectionCard>
    </PageShell>
  ),
  component: function ClassesPage() {
    return <ClassesView {...Route.useLoaderData()} />;
  },
});
