import { ORDER_TONE } from "@/components/dashboard/analytics/status-tones";
import { calendarDays } from "@/lib/analytics/calendar-days";
import { calendarSkeletonHeight } from "@/lib/analytics/calendar-height";
import { getCustomerStats, getSignupDaily, getSignupTrend, getSubscriptionMix, getTopCities } from "@/lib/analytics/customers.service";
import { ordersDrillHref } from "@/lib/analytics/drill";
import { grainUnitForRange } from "@/lib/analytics/revenue";
import { DATE_BASIS_LABEL, type AnalyticsScope } from "@/lib/analytics/scope-types";
import type { StatWire } from "./stat-wire";

// The customers tab's sections, shared by both apps. The caller has already passed customer:read and order:read.
export const customersLayout = (scope: AnalyticsScope) => ({ unit: grainUnitForRange(scope.fromMs, scope.toMs, scope.tz), calendarHeight: calendarSkeletonHeight(scope) });

export async function customersStats(scope: AnalyticsScope): Promise<StatWire[]> {
  const s = await getCustomerStats(scope);
  return [
    { label: "Customers", value: s.customers, hint: `With an order · ${DATE_BASIS_LABEL.orders}`, badge: "Accounts", badgeTone: "neutral" },
    { label: "Active customers", value: s.activeCustomers, hint: `Active plan created or running in range · ${DATE_BASIS_LABEL.orders}`, badge: "Active", badgeTone: "ok" },
    {
      label: "Paused customers",
      value: s.pausedToday,
      hint: "Active plan with a paused delivery · today",
      tone: s.pausedToday > 0 ? "warn" : undefined,
      badge: "Paused",
      badgeTone: s.pausedToday > 0 ? "warn" : "neutral",
    },
    {
      label: "Cancelled orders",
      value: s.cancelledOrders,
      hint: DATE_BASIS_LABEL.orders,
      href: ordersDrillHref(scope, { status: ["cancelled"] }),
      badge: "Cancelled",
      badgeTone: "neutral",
    },
  ];
}

export async function customersSignups(scope: AnalyticsScope) {
  return { rows: await getSignupTrend(scope), daily: customersLayout(scope).unit === "day" };
}

export async function customersCalendar(scope: AnalyticsScope) {
  const rows = await getSignupDaily(scope);
  return { ...calendarDays(scope), days: rows.map((r) => ({ date: r.iso, value: r.n })) };
}

export async function customersMix(scope: AnalyticsScope) {
  const rows = await getSubscriptionMix(scope);
  return rows.map((r) => ({ label: r.status, value: r.n, tone: ORDER_TONE[r.key] ?? ("chart" as const), href: ordersDrillHref(scope, { status: [r.key] }) }));
}

export const customersCities = (scope: AnalyticsScope) => getTopCities(500, scope);
