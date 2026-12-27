import { Badge } from "@foundry/ui/admin/badge";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { PageLoading } from "@foundry/navigation/page-loading";
import { Pager } from "@foundry/ui/admin/pager";
import { Panel } from "@foundry/ui/admin/panel";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { ListToolbar } from "../../../../../components/page/list-toolbar";
import { filterRows, listSearch, usePaged } from "../../../../../components/page/paging";
import { PageHeader } from "../../../../../components/shell/page-header";
import { errorText } from "../../../../../lib/error-copy";
import { templatesFn } from "../../../../../lib/notify/notify.fns";
import type { EventCategory } from "../../../../../lib/notify/templates";

const crumbs = [{ label: "Notifications", to: "/app/staff/notifications" }, { label: "Templates" }];
const CATEGORIES: EventCategory[] = ["Account", "Orders", "Payments", "Wallet", "Schedule", "Support", "Reminders"];

export const Route = createFileRoute("/app/staff/notifications/templates/")({
  validateSearch: (s: Record<string, unknown>) => listSearch(s, "category", "wording"),
  loader: () => templatesFn(),
  pendingComponent: () => (
    <>
      <PageHeader title="Templates" crumbs={crumbs} />
      <ListToolbar placeholder="Search emails" />
      <PageLoading layout="list" className="px-4 pb-4" />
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
  const search = Route.useSearch();
  // Ordered by section first, so a page never splits a section apart.
  const ordered = CATEGORIES.flatMap((category) => (data?.rows ?? []).filter((r) => r.category === category));
  const paged = usePaged(
    filterRows(ordered, search, (r) => [r.label], {
      category: (r, v) => r.category === v,
      wording: (r, v) => r.customised === (v === "yours"),
    }),
  );
  if (!data) return <DeniedState />;
  return (
    <>
      <PageHeader title="Templates" crumbs={crumbs} />
      <p className="px-4 text-sm text-muted-foreground">The wording of each automatic email. The greeting and your kitchen details at the bottom are added to every email.</p>
      <ListToolbar
        placeholder="Search emails"
        facets={[
          { key: "category", label: "Category", options: CATEGORIES.map((c) => ({ value: c, label: c })) },
          { key: "wording", label: "Wording", options: [{ value: "yours", label: "Your wording" }, { value: "builtin", label: "Built in" }] },
        ]}
      />
      <div className="grid gap-6 pb-8">
        {paged.rows.length === 0 ? <p className="px-4 text-sm text-muted-foreground">No email matches that search.</p> : null}
        {CATEGORIES.map((category) => {
          const rows = paged.rows.filter((r) => r.category === category);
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
        <Pager page={paged.page} pages={paged.pages} />
      </div>
    </>
  );
}
