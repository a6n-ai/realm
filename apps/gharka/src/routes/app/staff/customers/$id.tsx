import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { PageLoading } from "@foundry/navigation/page-loading";
import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { ConsoleLink } from "@foundry/ui/admin/router";
import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { BoxIcon, MapPinIcon, PencilIcon, PlusIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { AddressDialog, CustomerDialog } from "../../../../components/customers/forms";
import { NewOrderDialog } from "../../../../components/orders/new-order";
import { shortDate } from "../../../../components/orders/format";
import { EstimateButton } from "../../../../components/estimate/estimate-dialog";
import { PageHeader } from "../../../../components/shell/page-header";
import { ordersFn } from "../../../../lib/orders/orders.fns";
import { customerFn } from "../../../../lib/customers/customers.fns";
import { errorText } from "../../../../lib/error-copy";
import { formatAed } from "../../../../lib/plan-builder";
import { customerWalletFn } from "../../../../lib/wallet/wallet.fns";
import { sourceName } from "../../../../lib/lead-sources/schemas";
import { AdjustWalletDialog } from "../../../../components/wallet/adjust-dialog";
import { WalletHistory } from "../../../../components/wallet/history";

const dateFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Dubai" });

export const Route = createFileRoute("/app/staff/customers/$id")({
  loader: async ({ params }) => {
    const [record, orders, wallet] = await Promise.all([
      customerFn({ data: { id: params.id } }),
      ordersFn({ data: { tab: "all", customerId: params.id, page: 1 } }),
      customerWalletFn({ data: { customerId: params.id } }),
    ]);
    // null orders or wallet: this viewer cannot see them, so the card is left out.
    return record ? { ...record, orders, wallet } : null;
  },
  pendingComponent: () => (
    <>
      <PageHeader title="Customer" crumbs={[{ label: "Customers", to: "/app/staff/customers" }, { label: "Customer" }]} />
      <PageLoading layout="detail" className="px-4 pb-4" />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: CustomerPage,
});

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[9rem_minmax(0,1fr)] gap-2 py-2 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children || "—"}</dd>
    </div>
  );
}

function Card({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="grid content-start gap-2 rounded-xl border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function CustomerPage() {
  const data = Route.useLoaderData();
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [ordering, setOrdering] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const goTo = useNavigate();
  if (!data) return <DeniedState />;
  const c = data.customer;
  if (!c) return <ErrorState error={new Error("not_found")} errorText={errorText} />;

  return (
    <>
      <PageHeader
        title={c.name}
        crumbs={[{ label: "Customers", to: "/app/staff/customers" }, { label: c.name }]}
        badge={c.signedUp ? <Badge variant="secondary">Signed up</Badge> : null}
        actions={
          <>
            <EstimateButton name={c.name} />
            {data.canEdit ? (
              <Button variant="outline" onClick={() => setEditing(true)} prefix={<PencilIcon />}>
                Edit
              </Button>
            ) : null}
          </>
        }
      />
      <div className="grid gap-4 px-4 pb-8 lg:grid-cols-2">
        <Card title="Details">
          <dl className="divide-y">
            <Row label="Phone">{c.phone ? <a href={`tel:${c.phone}`} className="font-mono">{c.phone}</a> : null}</Row>
            <Row label="Email">{c.email ? <a href={`mailto:${c.email}`}>{c.email}</a> : null}</Row>
            <Row label="Found us via">{sourceName(data.sources, c.source)}</Row>
            <Row label="Customer since">{dateFmt.format(c.createdAt)}</Row>
            <Row label="Dietary">{c.dietary}</Row>
            <Row label="Notes">{c.notes}</Row>
          </dl>
        </Card>
        <Card
          title="Addresses"
          action={
            data.canEdit && c.addresses.length ? (
              <Button size="sm" variant="ghost" onClick={() => setAdding(true)} prefix={<PlusIcon />}>
                Add
              </Button>
            ) : null
          }
        >
          {c.addresses.length ? (
            <ul className="divide-y">
              {c.addresses.map((a) => (
                <li key={a.id} className="grid gap-0.5 py-2 text-sm">
                  <p className="flex items-center gap-2 font-medium">
                    {a.label}
                    {a.isDefault ? <Badge variant="outline">Default</Badge> : null}
                  </p>
                  <p>{[a.building, a.street, a.area, a.emirate].filter(Boolean).join(", ")}</p>
                  {a.instructions ? <p className="text-xs text-muted-foreground">{a.instructions}</p> : null}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={MapPinIcon}
              title="No address yet"
              description="Deliveries need one."
              action={data.canEdit ? <Button onClick={() => setAdding(true)}>Add address</Button> : undefined}
            />
          )}
        </Card>
        {data.orders ? (
          <Card
            title="Orders"
            action={
              data.orders.canCreate && data.orders.rows.length ? (
                <Button size="sm" variant="ghost" onClick={() => setOrdering(true)} prefix={<PlusIcon />}>
                  New order
                </Button>
              ) : null
            }
          >
            {data.orders.rows.length ? (
              <ul className="divide-y">
                {data.orders.rows.map((o) => (
                  <li key={o.id}>
                    <ConsoleLink to={`/app/staff/orders/${o.id}`} className="grid gap-0.5 py-2 text-sm hover:bg-muted/50">
                      <span className="flex items-center justify-between gap-2 font-medium">
                        {[o.planName, o.sizeName].filter(Boolean).join(", ")}
                        <span className="font-mono text-xs tabular-nums">{formatAed(o.totalAed)}</span>
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {o.status === "cancelled" ? "Cancelled · " : o.status === "pending" ? (o.awaitsPayment ? "Waiting for payment · " : "To approve · ") : ""}
                        {shortDate(o.startDate)} – {shortDate(o.lastDate)} · {o.remaining} of {o.days} days left
                      </span>
                    </ConsoleLink>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                icon={BoxIcon}
                title="No orders yet"
                action={data.orders.canCreate ? <Button onClick={() => setOrdering(true)}>New order</Button> : undefined}
              />
            )}
          </Card>
        ) : null}
        {data.wallet?.wallet ? (
          <Card
            title={`Wallet · ${formatAed(data.wallet.wallet.balanceAed)}`}
            action={
              data.wallet.canAdjust ? (
                <Button size="sm" variant="ghost" onClick={() => setAdjusting(true)}>
                  Credit or debit
                </Button>
              ) : null
            }
          >
            <WalletHistory entries={data.wallet.wallet.entries.slice(0, 10)} />
          </Card>
        ) : null}
      </div>
      {editing ? <CustomerDialog customer={c} sources={data.sources} onClose={() => setEditing(false)} /> : null}
      {ordering ? <NewOrderDialog customerId={c.id} onClose={() => setOrdering(false)} onCreated={(id) => void goTo({ to: "/app/staff/orders/$id", params: { id } })} /> : null}
      {adjusting && data.wallet?.wallet ? <AdjustWalletDialog customerId={c.id} customerName={c.name} balanceAed={data.wallet.wallet.balanceAed} onClose={() => setAdjusting(false)} /> : null}
      {adding ? <AddressDialog customerId={c.id} first={!c.addresses.length} onClose={() => setAdding(false)} /> : null}
    </>
  );
}
