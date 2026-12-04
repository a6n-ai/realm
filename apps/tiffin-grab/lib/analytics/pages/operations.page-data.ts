import { DELIVERY_TONE } from "@/components/dashboard/analytics/status-tones";
import { calendarSkeletonHeight } from "@/lib/analytics/calendar-height";
import { getDeliveriesDaily, getDeliveryStatusMix, getOperationsStats, getRouteLoadByDriver } from "@/lib/analytics/operations.service";
import { DATE_BASIS_LABEL, type AnalyticsScope } from "@/lib/analytics/scope-types";
import { isoDateInZone } from "@foundry/commons/util/dates";
import { once } from "./once";
import type { StatWire } from "./stat-wire";

// The operations tab's sections, shared by both apps. The caller has already passed delivery:read.
export function operationsSources(scope: AnalyticsScope) {
  return { scope, stats: once(() => getOperationsStats(scope)) };
}
type Sources = ReturnType<typeof operationsSources>;

export const operationsLayout = (scope: AnalyticsScope) => ({ calendarHeight: calendarSkeletonHeight(scope, false) });

export async function operationsStats({ stats }: Sources): Promise<StatWire[]> {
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

export async function operationsSkips({ stats }: Sources) {
  const s = await stats();
  return { skipped: s.skipped, total: s.totalDeliveries };
}

export async function operationsCalendar({ scope }: Sources) {
  const rows = await getDeliveriesDaily(scope);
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

export async function operationsStatuses({ scope }: Sources) {
  const rows = await getDeliveryStatusMix(scope);
  return rows.map((r) => ({ label: r.status, value: r.n, tone: DELIVERY_TONE[r.key] ?? ("chart" as const) }));
}

export const operationsDrivers = ({ scope }: Sources) => getRouteLoadByDriver(50, scope);
