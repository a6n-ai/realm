"use client";

import type { PricingResult } from "@/lib/pricing";
import type { CreateOrderInput } from "@/lib/orders/create-order";
import { OrderPricingBreakdown } from "@/app/(dashboard)/dashboard/_order/order-pricing-breakdown";
import { formatMoney } from "@foundry/commons";
import type { CategoryRules } from "@/lib/catalog/category-rules";
import type { DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { splitLabel, weeklyUnitsOf } from "@/lib/orders/ordering";
import { planRules } from "../../_order/order-draft";

type Catalog = {
  plans: { key: string; name: string; foodCategory?: string }[];
  mealSizes: { id: string; name: string }[];
  frequencies: { key: string; name: string; weekdays?: string[] | null }[];
  foodCategories?: Pick<CategoryRules, "key" | "ordering">[];
};

export type CreatedOrderFacts = {
  deploymentId: string;
  customer: { fullName: string; phone: string; email: string };
  meal: string;
  plan: string;
  schedule: string;
  startDate: string;
  address: string;
  paymentMethod: string | null;
  addons: string[];
};

const DAY: Record<string, string> = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };

export function createdOrderFacts(
  deploymentId: string,
  order: CreateOrderInput,
  catalog: Catalog,
  paymentMethod: string | null,
  addonNames: Record<string, string>,
): CreatedOrderFacts {
  const s = order.selections;
  const trialDays = s.trialDays;
  const freq = catalog.frequencies.find((f) => f.key === s.frequencyKey);
  const quantity = planRules(catalog, order.planKey)?.ordering === "quantity";
  const units = s.unitsPerDelivery ?? [];
  const mealSchedule = [
    trialDays != null
      ? `${trialDays} trial ${trialDays === 1 ? "meal" : "meals"}`
      : `${s.durationWeeks} ${s.durationWeeks === 1 ? "week" : "weeks"}`,
    freq?.name,
    trialDays != null ? null : `${weeklyUnitsOf(units)} meals a week (${splitLabel(units, (freq?.weekdays ?? []) as DayOfWeek[])})`,
  ].filter(Boolean).join(" · ");
  return {
    deploymentId,
    customer: { fullName: order.contact.fullName, phone: order.contact.phone, email: order.contact.email },
    meal: catalog.mealSizes.find((m) => m.id === s.mealSizeId)?.name ?? "Meal",
    plan: catalog.plans.find((p) => p.key === order.planKey)?.name ?? "",
    schedule: quantity ? mealSchedule : [
      trialDays != null ? `${trialDays} trial ${trialDays === 1 ? "day" : "days"}` : `${s.durationWeeks} ${s.durationWeeks === 1 ? "week" : "weeks"}`,
      catalog.frequencies.find((f) => f.key === s.frequencyKey)?.name,
      s.eatingDays?.length ? `eating ${s.eatingDays.map((d) => DAY[d] ?? d).join(", ")}` : null,
    ].filter(Boolean).join(" · "),
    startDate: s.startDate,
    address: [order.contact.addressLine, order.contact.city, order.contact.postalCode].filter(Boolean).join(", "),
    paymentMethod,
    addons: (s.addonSelections ?? []).map((a) => `${addonNames[a.key] ?? a.key} × ${a.qty}`),
  };
}

/** A WhatsApp-ready recap (*bold* renders there): what was ordered, when it starts, the price, and how to pay. */
export function whatsAppOrderMessage(facts: CreatedOrderFacts, preview: PricingResult | null, payUrl: string | null, currency: string): string {
  const money = (n: number) => formatMoney(n, currency);
  const first = facts.customer.fullName.trim().split(/\s+/)[0];
  return [
    `Hi${first ? ` ${first}` : ""}! Your TiffinGrab order *${facts.deploymentId}* is created.`,
    "",
    `*Meal:* ${[facts.plan, facts.meal].filter(Boolean).join(" · ")}`,
    ...(facts.addons.length ? [`*Add-ons:* ${facts.addons.join(", ")}`] : []),
    `*Schedule:* ${facts.schedule}`,
    `*Starts:* ${facts.startDate}`,
    `*Delivery to:* ${facts.address}`,
    ...(preview
      ? [
          "",
          ...preview.lineItems.map((l) => `${l.label}: ${money(l.amount)}`),
          ...preview.adjustments.map((a) => `${a.label}: -${money(a.amount)}`),
          ...(preview.taxLines ?? []).map((t) => `${t.name} (${t.ratePct}%): ${money(t.amount)}`),
          `*Total: ${money(preview.total)}*`,
        ]
      : []),
    "",
    payUrl ? `Please pay here to confirm your plan: ${payUrl}` : "Payment received. Your plan is confirmed.",
  ].join("\n");
}

/** What was just created, so staff can read it back to the customer before closing the sheet. */
export function CreatedOrderDetails({ facts, preview, currency }: { facts: CreatedOrderFacts; preview: PricingResult | null; currency: string }) {
  const rows: [string, string][] = [
    ["Customer", [facts.customer.fullName, facts.customer.phone, facts.customer.email].filter(Boolean).join(" · ")],
    ["Meal", [facts.plan, facts.meal].filter(Boolean).join(" · ")],
    ...(facts.addons.length ? ([["Add-ons", facts.addons.join(", ")]] as [string, string][]) : []),
    ["Schedule", facts.schedule],
    ["Starts", facts.startDate],
    ["Delivery", facts.address],
    ...(facts.paymentMethod ? ([["Payment", facts.paymentMethod]] as [string, string][]) : []),
  ];
  return (
    <section className="grid gap-4">
      <dl className="grid grid-cols-[6rem_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="min-w-0 break-words">{v}</dd>
          </div>
        ))}
      </dl>
      {preview && <OrderPricingBreakdown result={preview} currency={currency} />}
    </section>
  );
}
