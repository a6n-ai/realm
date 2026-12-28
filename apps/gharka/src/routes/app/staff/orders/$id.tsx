import { ConfirmDialog } from "@foundry/ui/admin/confirm-dialog";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { PageLoading } from "@foundry/navigation/page-loading";
import { confirmAction, runAction } from "@foundry/ui/admin/run-action";
import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { ConsoleLink } from "@foundry/ui/admin/router";
import { SearchTabs } from "@foundry/ui/admin/search-tabs";
import { StatCards } from "@foundry/ui/admin/stat-cards";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { Activity } from "../../../../components/orders/detail/activity";
import { Deliveries } from "../../../../components/orders/detail/deliveries";
import { Owner } from "../../../../components/orders/detail/edit";
import { LookoutBanner, LookoutButton } from "../../../../components/orders/detail/lookout";
import { Overview } from "../../../../components/orders/detail/overview";
import { Receipt } from "../../../../components/orders/detail/receipt";
import { Card, type OrderData } from "../../../../components/orders/detail/parts";
import { shortDate } from "../../../../components/orders/format";
import { OrderPayments } from "../../../../components/payments/order-payments";
import { PageHeader } from "../../../../components/shell/page-header";
import { errorText } from "../../../../lib/error-copy";
import { cancelOrderFn, orderFn, startOrderFn } from "../../../../lib/orders/orders.fns";
import { orderSummary } from "../../../../lib/orders/summary";
import { orderPaymentsFn } from "../../../../lib/payments/payments.fns";

const TABS = ["overview", "deliveries", "payments", "activity"] as const;
type Tab = (typeof TABS)[number];
const TITLES: Record<Tab, string> = { overview: "Overview", deliveries: "Deliveries", payments: "Payments", activity: "Activity" };

export const Route = createFileRoute("/app/staff/orders/$id")({
  validateSearch: (s: Record<string, unknown>): { tab?: Tab } => (TABS.includes(s.tab as Tab) ? { tab: s.tab as Tab } : {}),
  loader: async ({ params }) => {
    const [data, pay] = await Promise.all([orderFn({ data: { id: params.id } }), orderPaymentsFn({ data: { orderId: params.id } })]);
    return data ? { ...data, pay } : null;
  },
  pendingComponent: () => (
    <>
      <PageHeader title="Order" crumbs={[{ label: "Orders", to: "/app/staff/orders" }, { label: "Order" }]} />
      <PageLoading layout="detail" className="px-4 pb-4" />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: OrderPage,
});

function OrderPage() {
  const data = Route.useLoaderData();
  const { tab = "overview" } = Route.useSearch();
  const router = useRouter();
  const [cancelling, setCancelling] = useState(false);
  const [starting, setStarting] = useState(false);
  if (!data) return <DeniedState />;
  const o = data.order;
  if (!o) return <ErrorState error={new Error("not_found")} errorText={errorText} />;
  const view: OrderData = { ...data, order: o };
  const id = o.id;
  const live = o.status === "active";
  const waiting = o.status === "pending";
  const money = data.pay?.money;
  const tabs = TABS.filter((t) => t !== "payments" || money);
  const shown = tabs.includes(tab) ? tab : "overview";

  async function start() {
    setStarting(true);
    await runAction(() => startOrderFn({ data: { id } }), "Order approved", () => router.invalidate(), errorText);
    setStarting(false);
  }

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Orders", to: "/app/staff/orders" }, { label: o.customerName }]}
        title={o.customerName}
        description={["Order " + o.id, o.planName, o.sizeName].filter(Boolean).join(" \u00b7 ")}
        badge={o.others.some((x) => x.later && x.status !== "cancelled" && x.paymentStatus === "unpaid") ? <Badge variant="destructive">Unpaid renewal</Badge> : null}
        actions={
          <>
            <div className="flex items-center gap-2 text-sm">
              <span className="text-muted-foreground">Owner</span>
              <Owner data={view} />
            </div>
            {money && money.paidAed > 0 ? (
              <Button variant="outline" onClick={() => window.print()}>
                Receipt
              </Button>
            ) : null}
            {waiting && !o.awaitsPayment && data.canUpdate ? (
              <Button disabled={starting} onClick={() => void start()}>
                Approve order
              </Button>
            ) : null}
            <LookoutButton data={view} />
            {(live || waiting) && data.canCancel ? (
              <Button variant="outline" onClick={() => setCancelling(true)}>
                Cancel order
              </Button>
            ) : null}
          </>
        }
      />
      {money && money.paidAed > 0 ? <Receipt data={view} money={money} /> : null}
      <div className="grid gap-4 px-4 pb-8">
        <StatCards items={orderSummary(o, money ?? null, data.today)} />
        {o.others.length ? (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <span>Other plans</span>
            {o.others.map((x) => (
              <ConsoleLink key={x.id} to={`/app/staff/orders/${x.id}`} className="underline-offset-4 hover:underline">
                {`${x.planName}, ${x.days} days from ${shortDate(x.startDate)}${x.status === "cancelled" ? " (cancelled)" : ""}`}
              </ConsoleLink>
            ))}
          </p>
        ) : null}
        <LookoutBanner data={view} />
        <div className="-mx-3 min-w-0">
          <SearchTabs param="tab" tabs={tabs.map((t) => ({ value: t, label: TITLES[t] }))} />
        </div>
        {shown === "overview" ? <Overview data={view} /> : null}
        {shown === "deliveries" ? <Deliveries data={view} /> : null}
        {shown === "payments" && money && data.pay ? (
          <Card title="Payment">
            <OrderPayments orderId={o.id} live={live || waiting} money={money} stripe={data.pay.stripe} canCreate={data.pay.canCreate} canRefund={data.pay.canRefund} />
          </Card>
        ) : null}
        {shown === "activity" ? <Activity data={view} /> : null}
      </div>
      <ConfirmDialog
        open={cancelling}
        onOpenChange={setCancelling}
        title="Cancel this order?"
        description="Days whose cut-off has passed are already being cooked and stay. Every later day is cancelled."
        confirmLabel="Cancel order"
        onConfirm={() => confirmAction(() => cancelOrderFn({ data: { id } }), "Order cancelled", () => router.invalidate(), errorText)}
      />
    </>
  );
}
