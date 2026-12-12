import { EmptyState } from "@foundry/ui/admin/empty-state";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { Pager } from "@foundry/ui/admin/pager";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { SearchTabs } from "@foundry/ui/admin/search-tabs";
import { SearchInput, Toolbar } from "@foundry/ui/admin/toolbar";
import { useUrlFilter } from "@foundry/ui/admin/use-url-filter";
import { Button } from "@foundry/ui/admin/button";
import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { BoxIcon, PlusIcon } from "lucide-react";
import { useState } from "react";
import { NewOrderDialog } from "../../../../components/orders/new-order";
import { mealsLabel, OrderStatus, PaymentStatus, shortDate, tierLabel } from "../../../../components/orders/format";
import { Panel } from "@foundry/ui/admin/panel";
import { PageHeader } from "../../../../components/shell/page-header";
import { errorText } from "../../../../lib/error-copy";
import { ordersFn } from "../../../../lib/orders/orders.fns";
import { ORDER_TABS, type OrderTab } from "../../../../lib/orders/schemas";
import { formatAed } from "../../../../lib/plan-builder";

type Search = { tab?: OrderTab; q?: string; page?: number };
const TAB_LABEL: Record<OrderTab, string> = { active: "Active", pending: "To approve", upcoming: "Upcoming", ended: "Ended", cancelled: "Cancelled", all: "All" };

export const Route = createFileRoute("/app/staff/orders/")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    tab: ORDER_TABS.find((t) => t === s.tab),
    q: typeof s.q === "string" && s.q ? s.q.slice(0, 100) : undefined,
    page: Number(s.page) > 1 ? Math.floor(Number(s.page)) : undefined,
  }),
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => ({ data: await ordersFn({ data: { tab: deps.tab ?? "active", q: deps.q, page: deps.page ?? 1 } })}),
  pendingComponent: () => (
    <>
      <PageHeader title="Orders" crumbs={[{ label: "Orders" }]} />
      <OrdersHead />
      <ListSkeleton />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: OrdersPage,
});

// Also what shows while the list loads, so tabs and search never leave the page.
function OrdersHead({ counts }: { counts?: Record<OrderTab, number> }) {
  const [q, setQ] = useUrlFilter("q");
  return (
    <>
      <SearchTabs param="tab" reset={["page"]} tabs={ORDER_TABS.map((t) => ({ value: t, label: TAB_LABEL[t], count: counts?.[t] }))} />
      <Toolbar search={<SearchInput value={q} onChange={setQ} placeholder="Search customer, phone or order id" />} />
    </>
  );
}

function OrdersPage() {
  const { data } = Route.useLoaderData();
  const search = Route.useSearch();
  const goTo = useNavigate();
  const [creating, setCreating] = useState(false);
  if (!data) return <DeniedState />;
  const today = data.today;
  const add = data.canCreate ? (
    <Button onClick={() => setCreating(true)} prefix={<PlusIcon />}>
      New order
    </Button>
  ) : null;

  return (
    <>
      <PageHeader title="Orders" crumbs={[{ label: "Orders" }]} actions={add} />
      <OrdersHead counts={data.counts} />
      <Panel>
        <ResourceTable
          label="Orders"
          rows={data.rows}
          offset={(data.page - 1) * 25}
          rowKey={(o) => o.id}
          rowLabel={(o) => `${o.customerName}, ${o.planName}`}
          rowHref={(o) => ({ to: `/app/staff/orders/${o.id}` })}
          empty={
            search.q ? (
              "No order matches that search."
            ) : (
              <EmptyState icon={BoxIcon} title={`No ${TAB_LABEL[search.tab ?? "active"].toLowerCase()} orders`} description="Orders appear here once a plan is bought." action={add} />
            )
          }
          columns={[
            { header: "Customer", kind: "name", cell: (o) => o.customerName },
            { header: "Plan", cell: (o) => `${o.planName} · ${tierLabel(o.tier)}` },
            { header: "Owner", secondary: true, cell: (o) => o.ownerName ?? "—" },
            { header: "Meals", secondary: true, cell: (o) => mealsLabel(o.meals) },
            { header: "Next", cell: (o) => (o.status === "cancelled" ? "—" : shortDate(o.nextDate)) },
            { header: "Left", numeric: true, cell: (o) => `${o.remaining}/${o.days}` },
            { header: "Total", numeric: true, secondary: true, cell: (o) => formatAed(o.totalAed) },
            { header: "Payment", secondary: true, cell: (o) => <PaymentStatus status={o.paymentStatus} /> },
            { header: "Status", cell: (o) => <OrderStatus status={o.status} startDate={o.startDate} lastDate={o.lastDate} today={today} /> },
          ]}
        />
      </Panel>
      <div className="px-4 pb-8">
        <Pager page={data.page} hasNext={data.hasNext} />
      </div>
      {creating ? <NewOrderDialog onClose={() => setCreating(false)} onCreated={(id) => void goTo({ to: "/app/staff/orders/$id", params: { id } })} /> : null}
    </>
  );
}
