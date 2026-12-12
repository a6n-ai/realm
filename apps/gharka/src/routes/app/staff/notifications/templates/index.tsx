import { Badge } from "@foundry/ui/admin/badge";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { Panel } from "@foundry/ui/admin/panel";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { PageHeader } from "../../../../../components/shell/page-header";
import { errorText } from "../../../../../lib/error-copy";
import { templatesFn } from "../../../../../lib/notify/notify.fns";
import type { EventCategory } from "../../../../../lib/notify/templates";

const crumbs = [{ label: "Notifications", to: "/app/staff/notifications" }, { label: "Templates" }];
const CATEGORIES: EventCategory[] = ["Orders", "Payments", "Wallet", "Schedule", "Support"];

export const Route = createFileRoute("/app/staff/notifications/templates/")({
  loader: () => templatesFn(),
  pendingComponent: () => (
    <>
      <PageHeader title="Templates" crumbs={crumbs} />
      <ListSkeleton />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: TemplatesPage,
});

function TemplatesPage() {
  const data = Route.useLoaderData();
  if (!data) return <DeniedState />;
  return (
    <>
      <PageHeader title="Templates" crumbs={crumbs} />
      <p className="px-4 pb-4 text-sm text-muted-foreground">The wording of each automatic email. The greeting and your kitchen details at the bottom are added to every email.</p>
      <div className="grid gap-6 pb-8">
        {CATEGORIES.map((category) => {
          const rows = data.rows.filter((r) => r.category === category);
          return rows.length === 0 ? null : (
            <section key={category} className="grid gap-2">
              <h2 className="px-4 text-sm font-medium">{category}</h2>
              <Panel>
                <ResourceTable
                  label={`${category} emails`}
                  rows={rows}
                  rowKey={(r) => r.event}
                  rowLabel={(r) => r.label}
                  rowHref={(r) => ({ to: `/app/staff/notifications/templates/${r.event}` })}
                  empty={null}
                  columns={[
                    { header: "Email", kind: "name", cell: (r) => r.label },
                    { header: "Wording", cell: (r) => <Badge variant={r.customised ? "default" : "outline"}>{r.customised ? "Your wording" : "Built in"}</Badge> },
                  ]}
                />
              </Panel>
            </section>
          );
        })}
      </div>
    </>
  );
}
