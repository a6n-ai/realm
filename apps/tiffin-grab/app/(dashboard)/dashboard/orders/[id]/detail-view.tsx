import type { ReactNode } from "react";
import Link from "next/link";
import { EyeIcon, FileDownIcon, PackageIcon } from "lucide-react";
import { formatMoney as fmt } from "@foundry/commons";
import { Button } from "@foundry/ui/button";
import { Badge } from "@foundry/ui/badge";
import { BreadcrumbLabel } from "@/components/dashboard/app-breadcrumbs";
import { ReassignControl } from "@/components/dashboard/reassign/reassign-control";
import { StatCards } from "@/components/dashboard/stat-cards";
import { ORDER_STATUS_LABEL, PageHeader, SectionCard } from "@/components/ds";
import { humanDate } from "@/lib/deliveries/view";
import { formatEpoch } from "@/lib/format/datetime";
import type { OrderDetailPageData } from "@/lib/orders/order-detail.page-data";
import { reassignOrderAction } from "../actions";
import { TrialPill } from "../trial-pill";
import { ActivateCancelControls } from "./activate-cancel-controls";
import { AddAddonsControl } from "./add-addons-control";
import { ComplimentaryControl } from "./complimentary-control";
import { DeliveriesSection } from "./deliveries-section";
import { EatingDaysControl } from "./eating-days-control";
import { LookOutControl } from "./look-out-control";
import { OrderActivityLog } from "./order-activity-log";
import { OrderOverview } from "./order-summary-panel";
import { OrderTabs } from "./order-tabs";
import { PaymentsSection } from "./payments-section";
import { stageCards } from "./stage-cards";
import { StartDateControl } from "./start-date-control";

/** The record under the page shell. The inquiry card is a slot: Next streams it, TanStack loads it with the page. */
export function OrderDetailBody({ data, inquiryCard }: { data: OrderDetailPageData; inquiryCard: ReactNode }) {
  const { lookOut, pendingPay, toReview, projectedEnd } = data;
  const migration = data.activate.migration;
  const stats = stageCards({
    ...data.stages,
    statusLabel: ORDER_STATUS_LABEL[data.stages.displayStatus] ?? data.stages.displayStatus,
    fmt: (n) => fmt(n, data.currency),
    day: humanDate,
  });

  const headerActions = (
    <>
      <span className="inline-flex items-center gap-2 text-sm">
        <span className="text-muted-foreground">Owner</span>
        {data.reassignStaff ? (
          <ReassignControl
            currentOwnerId={data.owner?.publicId ?? null}
            currentOwnerName={data.owner?.name ?? null}
            staff={data.reassignStaff}
            action={reassignOrderAction.bind(null, data.publicId)}
          />
        ) : (
          <span className="font-medium">{data.owner?.name ?? "Unassigned"}</span>
        )}
      </span>
      {data.trial && <TrialPill className="self-center" />}
      <Button variant="outline" size="sm" render={<a href={data.receiptHref} download />}>
          <FileDownIcon />
          Receipt
        </Button>
      {data.lookOut == null && <LookOutControl orderId={data.publicId} />}
      {data.unpaidRenewal && (
        <Badge variant="outline" render={<Link href={`/dashboard/orders/${data.unpaidRenewal.publicId}`} />}>Renewal {data.unpaidRenewal.deploymentId} waiting for payment</Badge>
      )}
      <ActivateCancelControls orderId={data.publicId} {...data.activate} />
      {data.addAddons && <AddAddonsControl orderId={data.publicId} deploymentId={data.deploymentId} currency={data.currency} {...data.addAddons} />}
      {data.complimentary && <ComplimentaryControl {...data.complimentary} />}
    </>
  );

  return (
    <>
      <BreadcrumbLabel segment={data.publicId} label={`${data.deploymentId} · ${data.fullName}`} />
      <PageHeader
        icon={PackageIcon}
        title={data.fullName}
        subtitle={`Order ${data.deploymentId} · ${data.planName} · ${data.mealSizeName}`}
        actions={<div className="hidden flex-wrap items-center justify-end gap-2 sm:flex">{headerActions}</div>}
      />
      {/* Phones: actions get their own row so the name keeps the full width. */}
      <div className="-mt-2 flex flex-wrap gap-2 sm:hidden">{headerActions}</div>

      <StatCards items={stats} />

      {data.otherPlans.length > 0 && (
        <p data-testid="other-plans" className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {data.otherPlans.map((p) => (
            <span key={p.publicId}>
              {p.startDate > data.startDate ? "Renewal" : "Earlier plan"}{" "}
              <Link href={`/dashboard/orders/${p.publicId}`} className="text-foreground font-medium hover:underline">{p.deploymentId}</Link>
              {` · ${humanDate(p.startDate)} – ${humanDate(p.lastDelivery ?? p.lastDay)} · ${p.tiffinCount} tiffins`}
            </span>
          ))}
        </p>
      )}

      {lookOut && (
        <div role="status" data-testid="look-out-banner" className="border-warn/40 bg-warn/10 flex flex-wrap items-start gap-3 rounded-xl border px-4 py-3 text-sm">
          <EyeIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="font-medium">Look out for this order</p>
            {/* The note is the point of the flag: its own line, not buried in the byline. */}
            <p data-testid="look-out-note" className={lookOut.note ? "text-foreground my-1 whitespace-pre-line text-base text-pretty" : "text-muted-foreground"}>
              {lookOut.note ?? "No note was added."}
            </p>
            <p className="text-muted-foreground text-xs">
              Marked{lookOut.byName ? ` by ${lookOut.byName}` : ""} on {formatEpoch(lookOut.at, { mode: "date", timeZone: data.timezone })}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <LookOutControl orderId={data.publicId} flaggedNote={lookOut.note ?? ""} />
          </div>
        </div>
      )}

      {migration && (
        <div role="status" className="border-primary/40 bg-primary/5 rounded-xl border px-4 py-3 text-sm">
          <p className="font-medium">
            Imported from WordPress{migration.wordpress ? ` order #${migration.wordpress.orderId}` : ""}. Waiting to be started.
          </p>
          <p className="text-muted-foreground">
            {migration.wordpress?.lastDeliveredDate
              ? `WordPress last delivered ${humanDate(migration.wordpress.lastDeliveredDate)} (${migration.wordpress.deliveredCount} boxes). `
              : "WordPress has not delivered yet. "}
            {migration.tiffinCount} tiffins left · next due {humanDate(migration.startDate)}
            {projectedEnd ? ` · ends ${humanDate(projectedEnd)}` : ""}
            {migration.wordpress ? ` · balance as of ${humanDate(migration.wordpress.refreshedOn)}` : ""}
          </p>
        </div>
      )}

      {pendingPay && (
        <div role="status" className="border-warn/40 bg-warn/10 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3">
          <div className="min-w-0 text-sm">
            <p className="font-medium">Payment awaiting approval</p>
            <p className="text-muted-foreground">
              {fmt(Number(pendingPay.amount), data.currency)}
              {pendingPay.method === "etransfer" ? " by e-Transfer" : ""}
              {pendingPay.reference ? ` · ref ${pendingPay.reference}` : ""}
              {pendingPay.hasProof ? " · screenshot attached" : ""}
            </p>
          </div>
          <Button size="sm" render={<Link href={`/dashboard/orders/${data.publicId}?tab=payments`} scroll={false} />}>Review payment</Button>
        </div>
      )}

      <OrderTabs
        hidden={data.payments ? [] : ["payments"]}
        badges={toReview ? { payments: <Badge variant="secondary" className="h-5 px-1.5 tabular-nums">{toReview}</Badge> } : undefined}
        panels={{
          overview: (
            <OrderOverview
              {...data.overview}
              timezone={data.timezone}
              currency={data.currency}
              startAction={<StartDateControl {...data.startDateControl} />}
              eatingAction={data.eating ? <EatingDaysControl {...data.eating} /> : null}
              inquiryCard={inquiryCard}
            />
          ),
          deliveries: <DeliveriesSection {...data.deliveries} />,
          payments: data.payments && <PaymentsSection data={data.payments} currency={data.currency} timezone={data.timezone} />,
          activity: (
            <SectionCard title="Activity" subtitle="Every change on this order, by staff, the customer or the system.">
              <OrderActivityLog activities={data.activities} />
            </SectionCard>
          ),
        }}
      />
    </>
  );
}
