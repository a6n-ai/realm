import { EmptyState } from "@foundry/ui/admin/empty-state";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { PageLoading } from "@foundry/navigation/page-loading";
import { Pager } from "@foundry/ui/admin/pager";
import { Panel } from "@foundry/ui/admin/panel";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { SearchTabs } from "@foundry/ui/admin/search-tabs";
import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { LifeBuoyIcon, PlusIcon } from "lucide-react";
import { useCreate } from "../../../../components/shell/create-dialogs";
import { PageHeader } from "../../../../components/shell/page-header";
import { errorText } from "../../../../lib/error-copy";
import { TICKET_PAGE } from "../../../../lib/tickets/service";
import { categoryLabels } from "../../../../lib/tickets/categories";
import { PRIORITIES, PRIORITY_LABEL, type Priority, STATUS_LABEL, TICKET_TABS, type TicketTab } from "../../../../lib/tickets/schemas";
import { ticketsFn } from "../../../../lib/tickets/tickets.fns";
import { ListToolbar, type Facet } from "../../../../components/page/list-toolbar";
import { listSearch } from "../../../../components/page/paging";
import { useRefreshOn } from "../../../../components/tickets/live";

type Search = { tab?: TicketTab; q?: string; priority?: string; category?: string; page?: number };
const TAB_LABEL: Record<TicketTab, string> = { open: "Open", waiting: "Waiting on customer", resolved: "Resolved", all: "All" };
const facets = (categories: { key: string; name: string }[]): Facet[] => [
  { key: "priority", label: "Priority", options: PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABEL[p] })) },
  { key: "category", label: "Category", options: categories.map((c) => ({ value: c.key, label: c.name })) },
];
const when = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Dubai" });
const crumbs = [{ label: "Tickets" }];

export const Route = createFileRoute("/app/staff/tickets/")({
  validateSearch: (s: Record<string, unknown>): Search => ({ ...listSearch(s, "priority", "category"), tab: TICKET_TABS.find((t) => t === s.tab) }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => ticketsFn({ data: { tab: deps.tab ?? "open", q: deps.q, priority: deps.priority as Priority | undefined, category: deps.category, page: deps.page ?? 1 } }),
  pendingComponent: () => (
    <>
      <PageHeader title="Tickets" crumbs={crumbs} />
      <TicketsHead />
      <PageLoading layout="list" className="px-4 pb-4" />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: TicketsPage,
});

// Also what shows while the list loads, so tabs, search and filter never leave the page.
function TicketsHead({ counts, facets }: { counts?: Record<TicketTab, number>; facets?: Facet[] }) {
  return (
    <>
      <SearchTabs param="tab" reset={["page"]} tabs={TICKET_TABS.map((t) => ({ value: t, label: TAB_LABEL[t], count: counts?.[t] }))} />
      <ListToolbar placeholder="Search subject or customer" facets={facets} />
    </>
  );
}

function TicketsPage() {
  const data = Route.useLoaderData();
  useRefreshOn(data?.channel ?? null);
  const search = Route.useSearch();
  const create = useCreate();
  if (!data) return <DeniedState />;
  const add = data.canCreate ? (
    <Button onClick={() => create("ticket")} prefix={<PlusIcon />}>
      New ticket
    </Button>
  ) : null;

  return (
    <>
      <PageHeader title="Tickets" crumbs={crumbs} actions={add} />
      <TicketsHead counts={data.counts} facets={facets(data.categories)} />
      <Panel>
        <ResourceTable
          label="Tickets"
          rows={data.rows}
          offset={(data.page - 1) * TICKET_PAGE}
          rowKey={(t) => t.id}
          rowLabel={(t) => t.subject}
          rowHref={(t) => ({ to: `/app/staff/tickets/${t.id}` })}
          empty={
            search.q || search.priority || search.category ? (
              "No ticket matches that search."
            ) : (
              <EmptyState icon={LifeBuoyIcon} title="No tickets here" description="Log what a customer asked for by phone or WhatsApp." />
            )
          }
          columns={[
            { header: "Subject", kind: "name", cell: (t) => t.subject },
            { header: "Customer", cell: (t) => t.customerName },
            { header: "Category", secondary: true, cell: (t) => categoryLabels(data.categories, t.category, null).category },
            { header: "Status", cell: (t) => <Badge variant={t.status === "open" ? "default" : "secondary"}>{STATUS_LABEL[t.status]}</Badge> },
            { header: "Owner", secondary: true, cell: (t) => t.ownerName ?? "—" },
            { header: "Priority", secondary: true, cell: (t) => (t.priority === "urgent" ? <span className="font-medium text-destructive">{PRIORITY_LABEL[t.priority]}</span> : PRIORITY_LABEL[t.priority]) },
            { header: "Last activity", kind: "time", cell: (t) => when.format(t.lastMessageAt) },
          ]}
        />
      </Panel>
      <div className="px-4 pb-8">
        <Pager page={data.page} pages={data.pages} />
      </div>
    </>
  );
}
