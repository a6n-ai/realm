import type { Bound } from "@/lib/runtime/bound";
import { ORDER_TONE } from "@/components/dashboard/analytics/status-tones";
import { calendarDays } from "@/lib/analytics/calendar-days";
import { calendarSkeletonHeight } from "@/lib/analytics/calendar-height";
import type { getCustomerStats, getSignupDaily, getSignupTrend, getSubscriptionMix, getTopCities } from "@/lib/analytics/customers.service.d1";
import { ordersDrillHref } from "@/lib/analytics/drill";
import { grainUnitForRange } from "@/lib/analytics/revenue";
import { DATE_BASIS_LABEL, type AnalyticsScope } from "@/lib/analytics/scope-types";
import type { StatWire } from "./stat-wire";

/** What this page reads, so one body of logic serves both the Postgres and the D1 store. */
export type Deps = {
  getCustomerStats: Bound<typeof getCustomerStats>;
  getSignupDaily: Bound<typeof getSignupDaily>;
  getSignupTrend: Bound<typeof getSignupTrend>;
  getSubscriptionMix: Bound<typeof getSubscriptionMix>;
  getTopCities: Bound<typeof getTopCities>;
};


// The caller has already passed customer:read and order:read.
const customersLayout = (d: Deps, scope: AnalyticsScope) => ({ unit: grainUnitForRange(scope.fromMs, scope.toMs, scope.tz), calendarHeight: calendarSkeletonHeight(scope) });

async function customersStats(d: Deps, scope: AnalyticsScope): Promise<StatWire[]> {
  const s = await d.getCustomerStats(scope);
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

async function customersSignups(d: Deps, scope: AnalyticsScope) {
  return { rows: await d.getSignupTrend(scope), daily: customersLayout(d, scope).unit === "day" };
}

async function customersCalendar(d: Deps, scope: AnalyticsScope) {
  const rows = await d.getSignupDaily(scope);
  return { ...calendarDays(scope), days: rows.map((r) => ({ date: r.iso, value: r.n })) };
}

async function customersMix(d: Deps, scope: AnalyticsScope) {
  const rows = await d.getSubscriptionMix(scope);
  return rows.map((r) => ({ label: r.status, value: r.n, tone: ORDER_TONE[r.key] ?? ("chart" as const), href: ordersDrillHref(scope, { status: [r.key] }) }));
}

const customersCities = (d: Deps, scope: AnalyticsScope) => d.getTopCities(500, scope);

/** The page's data over whichever store `deps` read. */
export const customersWith = (d: Deps) => {
  const bind = <A extends unknown[], R>(f: (d: Deps, ...a: A) => R) => (...a: A): R => f(d, ...a);
  return {
    customersLayout: bind(customersLayout),
    customersStats: bind(customersStats),
    customersSignups: bind(customersSignups),
    customersCalendar: bind(customersCalendar),
    customersMix: bind(customersMix),
    customersCities: bind(customersCities),
  };
};

export type CustomersPage = ReturnType<typeof customersWith>;
