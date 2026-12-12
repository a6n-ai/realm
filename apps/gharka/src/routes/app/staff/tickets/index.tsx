import { EmptyState } from "@foundry/ui/admin/empty-state";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { Pager } from "@foundry/ui/admin/pager";
import { Panel } from "@foundry/ui/admin/panel";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { SearchTabs } from "@foundry/ui/admin/search-tabs";
import { SearchInput, Toolbar } from "@foundry/ui/admin/toolbar";
import { useUrlFilter } from "@foundry/ui/admin/use-url-filter";
import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { LifeBuoyIcon, PlusIcon } from "lucide-react";
import { useCreate } from "../../../../components/shell/create-dialogs";
import { PageHeader } from "../../../../components/shell/page-header";
import { errorText } from "../../../../lib/error-copy";
import { CATEGORY_LABEL, type Category, PRIORITY_LABEL, STATUS_LABEL, TICKET_TABS, type TicketTab } from "../../../../lib/tickets/schemas";
import { ticketsFn } from "../../../../lib/tickets/tickets.fns";

type Search = { tab?: TicketTab; q?: string; page?: number };
const TAB_LABEL: Record<TicketTab, string> = { open: "Open", waiting: "Waiting on customer", resolved: "Resolved", all: "All" };
const when = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Dubai" });
const crumbs = [{ label: "Tickets" }];

export const Route = createFileRoute("/app/staff/tickets/")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    tab: TICKET_TABS.find((t) => t === s.tab),
    q: typeof s.q === "string" && s.q ? s.q.slice(0, 100) : undefined,
    page: Number(s.page) > 1 ? Math.floor(Number(s.page)) : undefined,
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => ticketsFn({ data: { tab: deps.tab ?? "open", q: deps.q, page: deps.page ?? 1 } }),
  pendingComponent: () => (
    <>
      <PageHeader title="Tickets" crumbs={crumbs} />
      <TicketsHead />
      <ListSkeleton />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: TicketsPage,
});

// Also what shows while the list loads, so tabs and search never leave the page.
function TicketsHead({ counts }: { counts?: Record<TicketTab, number> }) {
  const [q, setQ] = useUrlFilter("q");
  return (
    <>
      <SearchTabs param="tab" reset={["page"]} tabs={TICKET_TABS.map((t) => ({ value: t, label: TAB_LABEL[t], count: counts?.[t] }))} />
      <Toolbar search={<SearchInput value={q} onChange={setQ} placeholder="Search subject or customer" />} />
    </>
  );
}

function TicketsPage() {
  const data = Route.useLoaderData();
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
      <TicketsHead counts={data.counts} />
      <Panel>
        <ResourceTable
          label="Tickets"
          rows={data.rows}
          offset={(data.page - 1) * 25}
          rowKey={(t) => t.id}
          rowLabel={(t) => t.subject}
          rowHref={(t) => ({ to: `/app/staff/tickets/${t.id}` })}
          empty={
            search.q ? (
              "No ticket matches that search."
            ) : (
              <EmptyState icon={LifeBuoyIcon} title="No tickets here" description="Log what a customer asked for by phone or WhatsApp." action={add} />
            )
          }
          columns={[
            { header: "Subject", kind: "name", cell: (t) => t.subject },
            { header: "Customer", cell: (t) => t.customerName },
            { header: "Category", secondary: true, cell: (t) => CATEGORY_LABEL[t.category as Category] ?? t.category },
            { header: "Status", cell: (t) => <Badge variant={t.status === "open" ? "default" : "secondary"}>{STATUS_LABEL[t.status]}</Badge> },
            { header: "Owner", secondary: true, cell: (t) => t.ownerName ?? "—" },
            { header: "Priority", secondary: true, cell: (t) => (t.priority === "urgent" ? <span className="font-medium text-destructive">{PRIORITY_LABEL[t.priority]}</span> : PRIORITY_LABEL[t.priority]) },
            { header: "Last activity", kind: "time", cell: (t) => when.format(t.lastMessageAt) },
          ]}
        />
      </Panel>
      <div className="px-4 pb-8">
        <Pager page={data.page} hasNext={data.hasNext} />
      </div>
    </>
  );
}
