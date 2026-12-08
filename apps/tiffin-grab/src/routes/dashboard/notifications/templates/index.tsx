import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/notifications/templates/(index)/loading";
import { BulkTemplatesView } from "@/app/(dashboard)/dashboard/notifications/templates/bulk-templates-view";
import { TemplateStats } from "@/app/(dashboard)/dashboard/notifications/templates/template-stats";
import { SectionCard } from "@/components/ds";
import { TemplateList } from "@/components/notifications/template-list";
import { loadTemplates } from "../../../../lib/notifications.fns";

export const Route = createFileRoute("/dashboard/notifications/templates/")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  preload: false,
  loader: ({ deps }) => loadTemplates({ data: deps.query }),
  pendingComponent: Loading,
  component: function TemplatesPage() {
    const { list, bulk } = Route.useLoaderData();
    return (
      <div className="space-y-6">
        <TemplateStats items={list.items} configured={list.configured} />
        <BulkTemplatesView data={bulk} />
        <SectionCard title="Templates" subtitle="A channel with no template does not send. Select an event to edit.">
          <TemplateList items={list.items} sort={list.sort} />
        </SectionCard>
      </div>
    );
  },
});
