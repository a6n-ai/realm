import { EmptyState } from "@foundry/ui/admin/empty-state";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { PageLoading } from "@foundry/navigation/page-loading";
import { Pager } from "@foundry/ui/admin/pager";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { Button } from "@foundry/ui/admin/button";
import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { BoxIcon, PlusIcon } from "lucide-react";
import { useState } from "react";
import { EstimateButton } from "../../../../components/estimate/estimate-dialog";
import { NewOrderDialog } from "../../../../components/orders/new-order";
import { OrderStatus, PaymentStatus, shortDate } from "../../../../components/orders/format";
import { Panel } from "@foundry/ui/admin/panel";
import { PageHeader } from "../../../../components/shell/page-header";
import { errorText } from "../../../../lib/error-copy";
import { ordersFn } from "../../../../lib/orders/orders.fns";
import { ORDER_TABS, type OrderTab, PAYMENT_STATUSES } from "../../../../lib/orders/schemas";
import { ORDER_PAGE } from "../../../../lib/orders/service";
import { formatAed } from "../../../../lib/plan-builder";
import { ListToolbar, type Facet } from "../../../../components/page/list-toolbar";
import { listSearch } from "../../../../components/page/paging";

type Search = { tab?: OrderTab; q?: string; plan?: string; payment?: string; page?: number };
type PaymentFilter = (typeof PAYMENT_STATUSES)[number] | undefined;
const PAYMENT_LABEL = { unpaid: "Unpaid", partial: "Part paid", paid: "Paid", refunded: "Refunded" } as const;
const TAB_LABEL: Record<OrderTab, string> = { active: "Active", pending: "To approve", upcoming: "Upcoming", ended: "Ended", cancelled: "Cancelled", lookout: "Look out for", all: "All" };

export const Route = createFileRoute("/app/staff/orders/")({
  validateSearch: (s: Record<string, unknown>): Search => ({ ...listSearch(s, "plan", "payment"), tab: ORDER_TABS.find((t) => t === s.tab) }),
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => ({ data: await ordersFn({ data: { tab: deps.tab ?? "active", q: deps.q, plan: deps.plan, payment: deps.payment as PaymentFilter, page: deps.page ?? 1 } }) }),
  pendingComponent: () => (
    <>
      <PageHeader title="Orders" crumbs={[{ label: "Orders" }]} />
      <OrdersHead />
      <PageLoading layout="list" className="px-4 pb-4" />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: OrdersPage,
});

// Also what shows while the list loads, so tabs, search and filter never leave the page.
const RARER: OrderTab[] = ["ended", "cancelled"];

function OrdersHead({ counts, plans }: { counts?: Record<OrderTab, number>; plans?: { key: string; name: string }[] }) {
  const facets: Facet[] | undefined = plans && [
    { key: "plan", label: "Plan", options: plans.map((p) => ({ value: p.key, label: p.name })) },
    { key: "payment", label: "Payment", options: PAYMENT_STATUSES.map((s) => ({ value: s, label: PAYMENT_LABEL[s] })) },
  ];
  const view = (t: OrderTab) => ({ value: t, label: TAB_LABEL[t], count: counts?.[t] });
  return (
    <ListToolbar
      placeholder="Search customer, phone or order id"
      views={{ param: "tab", label: "Order status", options: ORDER_TABS.filter((t) => !RARER.includes(t)).map(view), more: RARER.map(view) }}
      facets={facets}
    />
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
      <PageHeader
        title="Orders"
        crumbs={[{ label: "Orders" }]}
        actions={
          <>
            <EstimateButton />
            {add}
          </>
        }
      />
      <OrdersHead counts={data.counts} plans={data.plans} />
      <Panel>
        <ResourceTable
          label="Orders"
          rows={data.rows}
          offset={(data.page - 1) * ORDER_PAGE}
          rowKey={(o) => o.id}
          rowLabel={(o) => `${o.customerName}, ${o.planName}`}
          rowHref={(o) => ({ to: `/app/staff/orders/${o.id}` })}
          empty={
            search.q || search.plan || search.payment ? (
              "No order matches that search."
            ) : (
              <EmptyState icon={BoxIcon} title={`No ${TAB_LABEL[search.tab ?? "active"].toLowerCase()} orders`} description="Orders appear here once a plan is bought." />
            )
          }
          columns={[
            { header: "Customer", kind: "name", cell: (o) => o.customerName },
            { header: "Plan", cell: (o) => [o.planName, o.sizeName].filter(Boolean).join(" · ") },
            { header: "Owner", secondary: true, cell: (o) => o.ownerName ?? "—" },
            { header: "Meals", secondary: true, cell: (o) => o.mealsLabel },
            { header: "Next", cell: (o) => (o.status === "cancelled" ? "—" : shortDate(o.nextDate)) },
            { header: "Left", numeric: true, cell: (o) => `${o.remaining}/${o.days}` },
            { header: "Total", numeric: true, secondary: true, cell: (o) => formatAed(o.totalAed) },
            { header: "Payment", secondary: true, cell: (o) => <PaymentStatus status={o.paymentStatus} /> },
            { header: "Status", cell: (o) => <OrderStatus status={o.status} awaitsPayment={o.awaitsPayment} startDate={o.startDate} lastDate={o.lastDate} today={today} /> },
          ]}
        />
      </Panel>
      <div className="px-4 pb-8">
        <Pager page={data.page} pages={data.pages} />
      </div>
      {creating ? <NewOrderDialog onClose={() => setCreating(false)} onCreated={(id) => void goTo({ to: "/app/staff/orders/$id", params: { id } })} /> : null}
    </>
  );
}
