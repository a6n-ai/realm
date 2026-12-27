import { ConfirmDialog } from "@foundry/ui/admin/confirm-dialog";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { PageLoading } from "@foundry/navigation/page-loading";
import { ConsoleLink } from "@foundry/ui/admin/router";
import { confirmAction, runAction } from "@foundry/ui/admin/run-action";
import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { toast } from "@foundry/ui/admin/toast";
import { cn } from "@foundry/ui/cn";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { OrderStatus, PaymentStatus, shortDate } from "../../../../components/orders/format";
import { PageHeader } from "../../../../components/shell/page-header";
import { errorText } from "../../../../lib/error-copy";
import { cancelOrderFn, orderFn, setOrderSlotFn, pauseDayFn, resumeDayFn, startOrderFn } from "../../../../lib/orders/orders.fns";
import { OrderPayments } from "../../../../components/payments/order-payments";
import { methodLabel } from "../../../../components/payments/format";
import { orderPaymentsFn } from "../../../../lib/payments/payments.fns";
import type { ActivityRow, DeliveryRow } from "../../../../lib/orders/service";
import { pctText } from "../../../../lib/discounts/pricing";
import { formatAed } from "../../../../lib/plan-builder";
import { dayNumbers, DEFAULT_RULES, deliveryDaysLabel } from "../../../../lib/rules";
import { vatText } from "../../../../lib/vat";
import { Choice } from "../../../../components/customers/forms";

export const Route = createFileRoute("/app/staff/orders/$id")({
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

function Card({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn("grid content-start gap-3 rounded-xl border bg-card p-4", className)}>
      <h2 className="text-sm font-medium">{title}</h2>
      {children}
    </section>
  );
}

const NO_SLOT = "none";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[8rem_minmax(0,1fr)] gap-2 py-1.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children ?? "—"}</dd>
    </div>
  );
}

const DAY_STATE = {
  scheduled: "border-border bg-background",
  paused: "border-dashed border-border bg-muted/40 text-muted-foreground",
  cancelled: "border-border bg-muted/40 text-muted-foreground line-through",
} as const;

const ACTIVITY: Record<string, (a: ActivityRow) => string> = {
  created: (a) => `Order created: ${a.data?.days} days from ${shortDate(String(a.data?.start ?? ""))}`,
  slot_changed: (a) => `Delivery time: ${a.data?.from ?? "no slot"} to ${a.data?.to ?? "no slot"}`,
  started: (a) => `Order started: first delivery ${shortDate(String(a.data?.start ?? ""))}`,
  paused: (a) => `Paused ${shortDate(String(a.data?.date ?? ""))}, added ${shortDate(String(a.data?.makeup ?? ""))}`,
  resumed: (a) => `Resumed ${shortDate(String(a.data?.date ?? ""))}`,
  cancelled: () => "Order cancelled",
  holiday: (a) => `Kitchen closed ${shortDate(String(a.data?.date ?? ""))}, added ${shortDate(String(a.data?.makeup ?? ""))}`,
  holiday_removed: (a) => `Holiday removed, ${shortDate(String(a.data?.date ?? ""))} is back on`,
  payment: (a) => `${methodLabel(String(a.data?.method ?? ""))} payment of ${formatAed(Number(a.data?.amount ?? 0) / 100)}`,
  payment_link: (a) => `Stripe link sent for ${formatAed(Number(a.data?.amount ?? 0) / 100)}`,
  payment_cancelled: () => "Payment link cancelled",
  refund: (a) => `Refunded ${formatAed(Number(a.data?.amount ?? 0) / 100)}`,
  stripe_refund: (a) => `Stripe shows ${formatAed(Number(a.data?.refunded ?? 0) / 100)} refunded`,
  dispute: (a) => `Card dispute opened for ${formatAed(Number(a.data?.amount ?? 0) / 100)}`,
};
const when = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Dubai" });

function OrderPage() {
  const data = Route.useLoaderData();
  const router = useRouter();
  const [cancelling, setCancelling] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  if (!data) return <DeniedState />;
  const o = data.order;
  if (!o) return <ErrorState error={new Error("not_found")} errorText={errorText} />;
  const today = data.today;
  const live = o.status === "active";
  const waiting = o.status === "pending";
  const cardUnpaid = data.pay?.money?.payments.some((p) => p.method === "stripe" && (p.status === "pending" || p.status === "expired")) && data.pay.money.outstandingAed > 0;

  async function changeSlot(slot: string | null) {
    setBusy("slot");
    try {
      const res = await setOrderSlotFn({ data: { id: o!.id, slot } });
      if (!res.ok) return toast.error(errorText(new Error(res.code)));
      toast.success("Delivery time saved");
      await router.invalidate();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  async function start() {
    setBusy("start");
    await runAction(() => startOrderFn({ data: { id: o!.id } }), "Order approved", () => router.invalidate(), errorText);
    setBusy(null);
  }

  async function day(d: DeliveryRow) {
    setBusy(d.id);
    const pause = d.status === "scheduled";
    await runAction(
      () => (pause ? pauseDayFn : resumeDayFn)({ data: { orderId: o!.id, date: d.date } }),
      pause ? `${shortDate(d.date)} paused, a day was added at the end` : `${shortDate(d.date)} resumed`,
      () => router.invalidate(),
      errorText,
    );
    setBusy(null);
  }

  return (
    <>
      <PageHeader
        title={`${o.customerName} · ${o.planName}`}
        crumbs={[{ label: "Orders", to: "/app/staff/orders" }, { label: o.customerName }]}
        badge={<OrderStatus status={o.status} awaitsPayment={o.awaitsPayment} startDate={o.startDate} lastDate={o.lastDate} today={today} />}
        actions={
          <>
            {waiting && !o.awaitsPayment && data.canUpdate ? (
              <Button disabled={busy !== null} onClick={() => void start()}>
                Approve order
              </Button>
            ) : null}
            {(live || waiting) && data.canCancel ? (
              <Button variant="outline" onClick={() => setCancelling(true)}>
                Cancel order
              </Button>
            ) : null}
          </>
        }
      />
      <div className="grid gap-4 px-4 pb-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Card title={waiting ? `Deliveries · ${o.days} days, ${o.awaitsPayment ? "not paid" : "not approved"}` : `Deliveries · ${o.remaining} of ${o.days} to go`}>
          <p className="text-xs text-muted-foreground">
            {o.awaitsPayment ? "Starts by itself once it is paid in full. Take the payment under Payment." : waiting ? (cardUnpaid ? "The customer started a card payment and has not finished it. Approve only if they will pay another way." : "Approving books the delivery days. Record cash under Payment when you get it.") : data.canUpdate && live ? "Pause a day before its cut-off the evening before; it is added after the last delivery." : "Delivery days only."}
          </p>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
            {o.deliveries.map((d) => {
              const open = data.now < d.cutoffAt;
              const canToggle = data.canUpdate && live && open && !d.holidayId && (d.status === "scheduled" || d.status === "paused");
              return (
                <li key={d.id} className={cn("grid gap-1 rounded-lg border p-2.5 text-sm", DAY_STATE[d.status as keyof typeof DAY_STATE])}>
                  <span className="flex items-center justify-between gap-1">
                    <span className="font-medium">{shortDate(d.date)}</span>
                    {d.makeupFor ? <Badge variant="outline">Added</Badge> : null}
                  </span>
                  <span className="text-xs capitalize text-muted-foreground">{d.holidayId ? "Kitchen closed" : d.date === today ? "Today" : !open && d.status === "scheduled" ? (d.date < today ? "Delivered" : "Cooking") : d.status}</span>
                  {canToggle ? (
                    <Button size="sm" variant="ghost" className="justify-start px-0" disabled={busy === d.id} onClick={() => void day(d)}>
                      {d.status === "paused" ? "Resume" : "Pause"}
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </Card>
        <div className="grid content-start gap-4">
          <Card title="Summary">
            <dl>
              <Row label="Customer">
                <ConsoleLink to={`/app/staff/customers/${o.customerId}`} className="underline-offset-4 hover:underline">
                  {o.customerName}
                </ConsoleLink>
                {o.customerPhone ? <span className="block font-mono text-xs text-muted-foreground">{o.customerPhone}</span> : null}
              </Row>
              <Row label="Plan">{[o.planName, o.sizeName].filter(Boolean).join(", ")}</Row>
              <Row label="Meals">{o.mealsLabel}</Row>
              {o.deliveryWeekdays ? <Row label="Delivers">{deliveryDaysLabel({ ...DEFAULT_RULES, deliveryDays: dayNumbers(o.deliveryWeekdays) })}</Row> : null}
              {data.slots.length || o.deliverySlot ? (
                <Row label="Delivery time">
                  {data.canUpdate && (live || waiting) ? (
                    <Choice
                      id="ord-slot"
                      value={o.deliverySlot ?? NO_SLOT}
                      disabled={busy === "slot"}
                      onChange={(v) => void changeSlot(v === NO_SLOT ? null : v)}
                      placeholder="No slot"
                      options={[{ value: NO_SLOT, label: "No slot" }, ...[...new Set([...data.slots, ...(o.deliverySlot ? [o.deliverySlot] : [])])].map((s) => ({ value: s, label: s.replace("-", " – ") }))]}
                    />
                  ) : (
                    (o.deliverySlot?.replace("-", " – ") ?? "No slot")
                  )}
                </Row>
              ) : null}
              <Row label="Dates">{`${shortDate(o.startDate)} – ${shortDate(o.lastDate)}`}</Row>
              <Row label="Price">{`${formatAed(o.pricePerDayAed)} a day × ${o.days}`}</Row>
              {o.discountAed > 0 ? <Row label="Discount">{`${pctText(o.discountPct)} · −${formatAed(o.discountAed)}`}</Row> : null}
              {o.couponCode ? <Row label="Coupon">{`${o.couponCode} · −${formatAed(o.couponDiscountAed)}`}</Row> : null}
              {o.coinDiscountAed > 0 ? <Row label="Coins">{`${o.coinsUsed} used · −${formatAed(o.coinDiscountAed)}`}</Row> : null}
              <Row label="Total">
                <span className="font-mono tabular-nums">{formatAed(o.totalAed)}</span>
                {o.vatBps ? <span className="block text-xs text-muted-foreground">{vatText(o.totalAed, o.vatBps)}</span> : null}
              </Row>
              <Row label="Payment">
                <PaymentStatus status={o.paymentStatus} />
                {o.earnCoins > 0 ? <span className="block text-xs text-muted-foreground">{`Earns ${o.earnCoins} ${o.earnCoins === 1 ? "coin" : "coins"} when paid`}</span> : null}
              </Row>
              <Row label="Deliver to">{o.addressText}</Row>
              {o.ownerName ? <Row label="Owner">{o.ownerName}</Row> : null}
              {o.notes ? <Row label="Notes">{o.notes}</Row> : null}
            </dl>
          </Card>
          {data.pay?.money ? (
            <Card title="Payment">
              <OrderPayments orderId={o.id} live={live || waiting} money={data.pay.money} stripe={data.pay.stripe} canCreate={data.pay.canCreate} canRefund={data.pay.canRefund} />
            </Card>
          ) : null}
          <Card title="Activity">
            <ol className="grid gap-2">
              {o.activity.map((a) => (
                <li key={a.id} className="grid text-sm">
                  <span>{ACTIVITY[a.type]?.(a) ?? a.type}</span>
                  <span className="text-xs text-muted-foreground">
                    {when.format(a.createdAt)}
                    {a.actorName ? ` · ${a.actorName}` : ""}
                  </span>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>
      <ConfirmDialog
        open={cancelling}
        onOpenChange={setCancelling}
        title="Cancel this order?"
        description="Days whose cut-off has passed are already being cooked and stay. Every later day is cancelled."
        confirmLabel="Cancel order"
        onConfirm={() => confirmAction(() => cancelOrderFn({ data: { id: o.id } }), "Order cancelled", () => router.invalidate(), errorText)}
      />
    </>
  );
}
