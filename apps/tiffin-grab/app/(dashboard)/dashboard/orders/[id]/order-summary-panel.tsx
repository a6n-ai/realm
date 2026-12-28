import Link from "@/lib/web/link";
import type { ReactNode } from "react";
import { formatMoney as fmt } from "@foundry/commons";
import { Description, DescriptionList } from "@foundry/ui/admin/description";
import { Panel } from "@foundry/ui/admin/panel";
import { OrderPricingBreakdown } from "@/app/(dashboard)/dashboard/_order/order-pricing-breakdown";
import { formatEpoch } from "@/lib/format/datetime";
import { planDeliveryDays, planWeek, type DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import type { OverviewOrder } from "@/lib/orders/order-detail.page-data.d1";
import { isQuantityOrder, splitLabel, weeklyUnitsOf } from "@/lib/orders/ordering";

const cap = (d: string) => d[0].toUpperCase() + d.slice(1);
const dash = <span className="text-muted-foreground">—</span>;

export type OverviewCustomer = {
  publicId: string;
  name: string | null;
  email: string;
  phone: string | null;
} | null;

export function OrderOverview({
  order,
  customer,
  zoneName,
  timezone,
  currency,
  categoryLabels,
  startAction,
  eatingAction,
  inquiryCard,
}: {
  inquiryCard?: ReactNode;
  /** Edit control beside the eating days while they can still change. */
  eatingAction?: ReactNode;
  /** Edit control beside the start date while the plan hasn't started. */
  startAction?: ReactNode;
  order: OverviewOrder;
  customer: OverviewCustomer;
  zoneName: string | null;
  timezone: string;
  currency: string;
  categoryLabels: Record<string, string>;
}) {
  const snap = order.pricing;
  // A meal plan is counted in meals per week, not items, persons or eating days.
  const quantity = isQuantityOrder(order);
  // categoryCounts carries add-on rows too; the meal's own items are what's left after them.
  const addonByCategory = new Map<string, number>();
  for (const a of order.addons) addonByCategory.set(a.category, (addonByCategory.get(a.category) ?? 0) + a.qty);
  const categoryEntries = Object.entries(order.categoryCounts)
    .map(([key, qty]) => [key, qty - (addonByCategory.get(key) ?? 0)] as const)
    .filter(([, qty]) => qty > 0);
  const eatingDays = order.eatingDays as DayOfWeek[] | null;
  const deliveryDays = planDeliveryDays(order, { key: order.frequencyKey, weekdays: order.frequencyWeekdays as DayOfWeek[] | null });
  const trips = !quantity && eatingDays ? planWeek(deliveryDays, eatingDays) : null;
  const details = snap ? deliveryDetails(snap.deliveryCharge) : "";

  return (
    <>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel flush title="Plan & schedule">
          <DescriptionList layout="rows">
            <Description title="Plan" content={<>{order.planName}</>} />
            <Description title="Meal size" content={<>{order.mealSizeName}</>} />
            {!quantity && (
              <Description title="Items" content={<>
                {categoryEntries.length > 0
                  ? categoryEntries.map(([key, qty]) => `${qty}× ${categoryLabels[key] ?? key}`).join(", ")
                  : dash}
              </>} />
            )}
            {order.addons.length > 0 && (
              <Description title="Add-ons" content={<>
                {order.addons
                  .map((a) => `${a.qty}× ${a.name} · ${fmt(Number(a.pricePerTiffin), currency)}/tiffin`)
                  .join(", ")}
              </>} />
            )}
            {!quantity && <Description title="Persons" content={<>{order.persons}</>} />}
            <Description title="Meal slots" content={<>{order.mealSlots.map((m) => cap(m.replaceAll("_", " "))).join(", ")}</>} />
            <Description title="Frequency" content={<>{order.frequencyName}</>} />
            <Description title="Delivery days" content={<>{deliveryDays.map(cap).join(", ")}</>} />
            {quantity ? (
              <>
                <Description title="Meals per week" content={<><span className="tabular-nums">{weeklyUnitsOf(order.unitsPerDelivery)}</span></>} />
                <Description title="Split" content={<><span className="tabular-nums">{splitLabel(order.unitsPerDelivery ?? [], deliveryDays)}</span></>} />
              </>
            ) : (
              <Description title="Eating days" content={(eatingDays ?? deliveryDays).map(cap).join(", ")} action={eatingAction} />
            )}
            {/* A trip is one truck run. Only worth a row when a run carries more than one eating day. */}
            {trips?.some((t) => t.units > 1) && (
              <Description title="Combined trips" content={<>
                {trips.filter((t) => t.units > 1).map((t) => `${cap(t.day)} brings ${t.days.map(cap).join(" + ")}`).join(" · ")}
              </>} />
            )}
            <Description title="Start" content={`${order.startDate} · ${order.durationWeeks} week${order.durationWeeks === 1 ? "" : "s"}`} action={startAction} />
            <Description title={quantity ? "Meals" : "Tiffins"} content={<>
              <span className="tabular-nums">
                {order.tiffinCount} total
                {order.pooledTiffinCount > 0 ? ` · ${order.pooledTiffinCount} in pool` : ""}
              </span>
            </>} />
          </DescriptionList>
        </Panel>

        <Panel
          flush
          title="Customer & delivery"
          action={
            customer ? (
              <Link
                href={`/dashboard/customers/${customer.publicId}`}
                className="text-primary text-sm underline-offset-2 hover:underline"
              >
                Customer profile
              </Link>
            ) : undefined
          }
        >
          <DescriptionList layout="rows">
            <Description title="Name" content={<>{order.fullName}</>} />
            <Description title="Email" content={<>
              {customer?.email ? <a className="hover:underline" href={`mailto:${customer.email}`}>{customer.email}</a> : dash}
            </>} />
            <Description title="Phone" content={<>
              {customer?.phone ? <a className="tabular-nums hover:underline" href={`tel:${customer.phone}`}>{customer.phone}</a> : dash}
            </>} />
            <Description title="Address" content={<>
              {order.addressLine}
              {order.addressUnit ? `, Unit ${order.addressUnit}` : ""}
              <br />
              {order.city} {order.postalCode}
              {customer ? (
                <Link
                  href={`/dashboard/customers/${customer.publicId}/addresses`}
                  className="text-primary block text-sm underline-offset-2 hover:underline"
                >
                  Change address or notes
                </Link>
              ) : null}
            </>} />
            <Description title="Zone" content={<>{zoneName ?? dash}</>} />
            <Description title="Drop-off" content={<>{details || dash}</>} />
            <Description title="Instructions" content={<>{order.deliveryInstructions || dash}</>} />
            <Description title="Order ref" content={<>
              <span className="font-mono text-xs">{order.deploymentId}</span>
            </>} />
            <Description title="Internal ID" content={<>
              <span className="text-muted-foreground font-mono text-xs">{order.publicId}</span>
            </>} />
            <Description title="Created" content={<>{formatEpoch(order.createdAt, { mode: "datetime", timeZone: timezone })}</>} />
            <Description title="Updated" content={<>{formatEpoch(order.updatedAt, { mode: "datetime", timeZone: timezone })}</>} />
          </DescriptionList>
        </Panel>

        {inquiryCard}

        <Panel flush title="Pricing" description="Snapshot taken at checkout. Totals are computed server-side.">
        {snap ? (
          <OrderPricingBreakdown result={snap} currency={currency} />
        ) : (
          <div className="rounded-lg border p-4 text-sm">
            <div className="flex justify-between gap-2 font-semibold">
              <span>Total</span>
              <span className="tabular-nums">{fmt(Number(order.total), currency)}</span>
            </div>
            <p className="text-muted-foreground mt-1 text-xs">
              {order.tiffinCount} {quantity ? "meals" : "tiffins"} × {fmt(Number(order.perTiffinPrice), currency)}
            </p>
          </div>
        )}
        </Panel>
      </div>
    </>
  );
}

type ChargeSnapshot = {
  deliveryStrategies?: { name: string; group?: string | null }[];
  /** Orders placed before strategy groups carried one strategy. */
  deliveryStrategy?: { name: string } | null;
  addressTag?: { name: string } | null;
};

function deliveryDetails(charge: ChargeSnapshot | undefined): string {
  if (!charge) return "";
  const strategies = charge.deliveryStrategies ?? (charge.deliveryStrategy ? [charge.deliveryStrategy] : []);
  return [
    charge.addressTag ? `Address tag: ${charge.addressTag.name}` : null,
    ...strategies.map((s) => `${("group" in s && s.group) || "Delivery strategy"}: ${s.name}`),
  ]
    .filter(Boolean)
    .join(" · ");
}
