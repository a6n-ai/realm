import type { Bound } from "@/lib/runtime/bound";
import { DELIVERY_TONE } from "@/components/dashboard/analytics/status-tones";
import { calendarSkeletonHeight } from "@/lib/analytics/calendar-height";
import type { getDeliveriesDaily, getDeliveryStatusMix, getOperationsStats, getRouteLoadByDriver } from "@/lib/analytics/operations.service.d1";
import { DATE_BASIS_LABEL, type AnalyticsScope } from "@/lib/analytics/scope-types";
import { isoDateInZone } from "@foundry/commons/util/dates";
import { once } from "./once";
import type { StatWire } from "./stat-wire";

/** What this page reads, so one body of logic serves both the Postgres and the D1 store. */
export type Deps = {
  getDeliveriesDaily: Bound<typeof getDeliveriesDaily>;
  getDeliveryStatusMix: Bound<typeof getDeliveryStatusMix>;
  getOperationsStats: Bound<typeof getOperationsStats>;
  getRouteLoadByDriver: Bound<typeof getRouteLoadByDriver>;
};


// The caller has already passed delivery:read.
function operationsSources(d: Deps, scope: AnalyticsScope) {
  return { scope, stats: once(() => d.getOperationsStats(scope)) };
}
type Sources = ReturnType<typeof operationsSources>;

const operationsLayout = (d: Deps, scope: AnalyticsScope) => ({ calendarHeight: calendarSkeletonHeight(scope, false) });

async function operationsStats(d: Deps, { stats }: Sources): Promise<StatWire[]> {
  const s = await stats();
  return [
    { label: "Total deliveries", value: s.totalDeliveries, hint: `All deliveries in range, any status · ${DATE_BASIS_LABEL.deliveries}`, badge: "All statuses", badgeTone: "neutral" },
    {
      label: "Skipped",
      value: s.skipped,
      hint: `Held or skipped by the customer · ${DATE_BASIS_LABEL.deliveries}`,
      tone: s.skipped > 0 ? "warn" : undefined,
      badge: "Skipped",
      badgeTone: s.skipped > 0 ? "warn" : "neutral",
    },
    {
      label: "Cancelled",
      value: s.cancelled,
      hint: `Cancelled before going out · ${DATE_BASIS_LABEL.deliveries}`,
      tone: s.cancelled > 0 ? "warn" : undefined,
      badge: "Cancelled",
      badgeTone: s.cancelled > 0 ? "warn" : "neutral",
    },
    { label: "Skip rate", value: `${s.skipRatePct}%`, hint: `Skipped deliveries divided by all deliveries · ${DATE_BASIS_LABEL.deliveries}`, badge: "Rate", badgeTone: "brand" },
  ];
}

async function operationsSkips(d: Deps, { stats }: Sources) {
  const s = await stats();
  return { skipped: s.skipped, total: s.totalDeliveries };
}

async function operationsCalendar(d: Deps, { scope }: Sources) {
  const rows = await d.getDeliveriesDaily(scope);
  return {
    from: isoDateInZone(scope.fromMs, scope.tz),
    to: isoDateInZone(scope.toMs, scope.tz),
    days: rows.map((r) => ({
      date: r.iso,
      value: r.scheduled + r.paused + r.skipped + r.cancelled,
      breakdown: [
        { label: "Scheduled", value: r.scheduled },
        ...(r.paused > 0 ? [{ label: "Paused", value: r.paused }] : []),
        { label: "Skipped", value: r.skipped },
        { label: "Cancelled", value: r.cancelled },
      ],
    })),
  };
}

async function operationsStatuses(d: Deps, { scope }: Sources) {
  const rows = await d.getDeliveryStatusMix(scope);
  return rows.map((r) => ({ label: r.status, value: r.n, tone: DELIVERY_TONE[r.key] ?? ("chart" as const) }));
}

const operationsDrivers = (d: Deps, { scope }: Sources) => d.getRouteLoadByDriver(50, scope);

/** The page's data over whichever store `deps` read. */
export const operationsWith = (d: Deps) => {
  const bind = <A extends unknown[], R>(f: (d: Deps, ...a: A) => R) => (...a: A): R => f(d, ...a);
  return {
    operationsSources: bind(operationsSources),
    operationsLayout: bind(operationsLayout),
    operationsStats: bind(operationsStats),
    operationsSkips: bind(operationsSkips),
    operationsCalendar: bind(operationsCalendar),
    operationsStatuses: bind(operationsStatuses),
    operationsDrivers: bind(operationsDrivers),
  };
};

export type OperationsPage = ReturnType<typeof operationsWith>;
