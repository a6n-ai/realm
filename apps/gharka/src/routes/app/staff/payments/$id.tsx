import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { PageLoading } from "@foundry/navigation/page-loading";
import { ConsoleLink } from "@foundry/ui/admin/router";
import { createFileRoute, notFound, useRouter } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { usePaymentActions } from "../../../../components/payments/actions";
import { dateTime, methodLabel, PaymentBadge } from "../../../../components/payments/format";
import { PageHeader } from "../../../../components/shell/page-header";
import { errorText } from "../../../../lib/error-copy";
import { paymentFn } from "../../../../lib/payments/payments.fns";
import { formatAed } from "../../../../lib/plan-builder";

const LIST = { label: "Payments", to: "/app/staff/payments" };

export const Route = createFileRoute("/app/staff/payments/$id")({
  loader: async ({ params }) => {
    const data = await paymentFn({ data: { id: params.id } });
    if (data && !data.payment) throw notFound();
    return data;
  },
  pendingComponent: () => (
    <>
      <PageHeader title="Payment" crumbs={[LIST, { label: "Payment" }]} />
      <PageLoading layout="detail" className="px-4 pb-4" />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: PaymentPage,
});

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[8rem_minmax(0,1fr)] gap-2 py-1.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

const LINK = "underline-offset-4 hover:underline focus-visible:underline";

function PaymentPage() {
  const data = Route.useLoaderData();
  const actions = usePaymentActions({ canCreate: data?.canCreate ?? false, canRefund: data?.canRefund ?? false });
  if (!data?.payment) return <DeniedState />;
  const p = data.payment;
  return (
    <>
      <PageHeader
        title={`${p.customerName} · ${formatAed(p.amountAed)}`}
        crumbs={[LIST, { label: p.customerName }]}
        badge={<PaymentBadge status={p.status} refundedAed={p.refundedAed} amountAed={p.amountAed} link={p.checkoutUrl !== null} />}
        actions={actions.buttons(p)}
      />
      <div className="px-4 pb-8">
        <section aria-label="Payment details" className="max-w-2xl rounded-(--ui-radius-card) border bg-card p-4">
          <dl>
            <Row label="Customer">
              <ConsoleLink to={`/app/staff/customers/${p.customerId}`} className={LINK}>
                {p.customerName}
              </ConsoleLink>
            </Row>
            <Row label="Order">
              <ConsoleLink to={`/app/staff/orders/${p.orderId}`} className={LINK}>
                {p.planName ?? "Open order"}
              </ConsoleLink>
            </Row>
            <Row label="Method">{methodLabel(p.method)}</Row>
            <Row label="Amount">{formatAed(p.amountAed)}</Row>
            {p.refundedAed > 0 ? <Row label="Refunded">{formatAed(p.refundedAed)}</Row> : null}
            <Row label="Created">{dateTime.format(p.createdAt)}</Row>
            {p.paidAt ? <Row label="Paid">{dateTime.format(p.paidAt)}</Row> : null}
            {p.status === "pending" && p.checkoutUrl && p.expiresAt ? <Row label="Link expires">{dateTime.format(p.expiresAt)}</Row> : null}
            <Row label="Reference">{p.reference ?? "—"}</Row>
            {p.note ? <Row label="Note">{p.note}</Row> : null}
            <Row label="Payment ID">
              <span className="font-mono text-xs">{p.id}</span>
            </Row>
          </dl>
        </section>
      </div>
      {actions.dialogs}
    </>
  );
}
