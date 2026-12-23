import type { Ordering } from "@/db/schema/enums";
import type { Trip } from "@/lib/deliveries/view";
import type { PlanView } from "@/lib/deliveries/view/adapter";
import { publicDay, publicSubscription } from "@/lib/deliveries/view/public-day";
import type { Agenda } from "@/lib/deliveries/view/week";
import type { OrderPricingSnapshot, PricingResult } from "@/lib/pricing/types";

export type OrderWeek = {
  plan: PlanView;
  trips: Trip[];
  agenda: Agenda;
  weekStart: string;
  firstWeek: string;
  lastWeek: string;
  now: number;
};

export type OverviewOrderSource = {
  publicId: string;
  deploymentId: string;
  planName: string;
  mealSizeName: string;
  frequencyKey: string;
  frequencyName: string;
  frequencyWeekdays: string[] | null;
  addons: { key: string; name: string; category: string; qty: number; pricePerTiffin: string }[];
  categoryCounts: Record<string, number>;
  eatingDays: string[] | null;
  includeSaturday: boolean;
  includeSunday: boolean;
  trialLength: number | null;
  trialWeekdays: string[] | null;
  persons: number;
  mealSlots: string[];
  startDate: string;
  durationWeeks: number;
  tiffinCount: number;
  pooledTiffinCount: number;
  fullName: string;
  addressLine: string;
  addressUnit: string | null;
  city: string;
  postalCode: string;
  deliveryInstructions: string | null;
  createdAt: number;
  updatedAt: number;
  total: string;
  perTiffinPrice: string;
  ordering: Ordering;
  unitsPerDelivery: number[] | null;
};

/** The order fields the overview cards read. Everything else on the row (internal ids, raw jsonb) stays here. */
export type OverviewOrder = OverviewOrderSource & { pricing: PricingResult | null };

export type OrderDeliveries = {
  status: string;
  paymentReview: boolean;
  week: OrderWeek | null;
  readOnly: boolean;
  canEditDeliveryStatus: boolean;
  canEditMeals: boolean;
};

export function isPricingSnapshot(value: unknown): value is OrderPricingSnapshot {
  if (typeof value !== "object" || value == null) return false;
  return "subtotal" in value && "total" in value && Array.isArray((value as OrderPricingSnapshot).lineItems);
}

/** The quote only: the stored snapshot also holds coupon redemptions, price overrides and who made them. */
export function quoteOf(value: unknown): PricingResult | null {
  if (!isPricingSnapshot(value)) return null;
  const { lineItems, adjustments, taxLines, taxTotal, tiffinCount, deliveryCount, perTiffinPrice, subtotal, total, deliveryCharge } = value;
  return { lineItems, adjustments, taxLines, taxTotal, tiffinCount, deliveryCount, perTiffinPrice, subtotal, total, deliveryCharge };
}

export function overviewOrder(o: OverviewOrderSource & { pricingSnapshot: unknown }): OverviewOrder {
  const { publicId, deploymentId, planName, mealSizeName, frequencyKey, frequencyName, frequencyWeekdays, addons, categoryCounts, eatingDays, includeSaturday, includeSunday, trialLength, trialWeekdays, persons, mealSlots, startDate, durationWeeks, tiffinCount, pooledTiffinCount, fullName, addressLine, addressUnit, city, postalCode, deliveryInstructions, createdAt, updatedAt, total, perTiffinPrice, ordering, unitsPerDelivery } = o;
  return { publicId, deploymentId, planName, mealSizeName, frequencyKey, frequencyName, frequencyWeekdays, addons, categoryCounts, eatingDays, includeSaturday, includeSunday, trialLength, trialWeekdays, persons, mealSlots, startDate, durationWeeks, tiffinCount, pooledTiffinCount, fullName, addressLine, addressUnit, city, postalCode, deliveryInstructions, createdAt, updatedAt, total, perTiffinPrice, ordering, unitsPerDelivery, pricing: quoteOf(o.pricingSnapshot) };
}

/** The internal zone, meal size and dish ids stay on the server. */
export function withoutInternalIds(week: OrderWeek): OrderWeek {
  return { ...week, plan: { ...week.plan, sub: publicSubscription(week.plan.sub), days: week.plan.days.map(publicDay) } };
}

export function deliveryStateLabel(r: {
  holidayId: string | number | bigint | null;
  status: string;
  optimoCompletionStatus: string | null;
}): string {
  return r.holidayId != null && r.status !== "scheduled"
    ? "closed for a holiday"
    : r.status === "paused"
      ? "paused"
      : r.status === "skipped"
        ? (r.optimoCompletionStatus === "failed" ? "not delivered" : "on hold")
        : r.optimoCompletionStatus === "success"
          ? "marked delivered"
          : "not confirmed";
}
