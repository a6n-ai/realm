import { ORDER_TONE } from "@/components/dashboard/analytics/status-tones";
import { getComplaintKpis } from "@/lib/analytics/complaints.service";
import { getSubscriptionMix } from "@/lib/analytics/customers.service";
import { ordersDrillHref, paymentsHref } from "@/lib/analytics/drill";
import { countCustomers, countOrders } from "@/lib/analytics/metrics/orders";
import { getOrderCostsByDay } from "@/lib/analytics/order-weeks.service";
import { getDailyScorecard, getTrialToPlanConversion } from "@/lib/analytics/overview.service";
import { getProfitabilityReport } from "@/lib/analytics/profitability.service";
import { grainUnitForRange } from "@/lib/analytics/revenue";
import { getRevenueCohortMix, getRevenueReport } from "@/lib/analytics/revenue.service";
import { DATE_BASIS_LABEL, type AnalyticsScope } from "@/lib/analytics/scope-types";
import { analyticsHref, type AnalyticsSearchParams } from "@/lib/analytics/shared-filter-params";
import { currentMonth } from "@/lib/dates/epoch-window";
import { PAID } from "@/lib/payments/status";
import { getMoneyFormatter } from "@/lib/settings";
import { complaintHref, scopeToComplaintFilters } from "@/lib/support/complaint-filters";
import { OPEN_STATUSES } from "@/lib/support/ticket-status";
import { isoDateInZone } from "@foundry/commons/util/dates";
import { once } from "./once";
import type { StatWire } from "./stat-wire";

// The overview tab's sections, shared by both apps. The caller has already passed the tab's permissions.
export function overviewSources(scope: AnalyticsScope) {
  return {
    scope,
    report: once(() => getRevenueReport(scope)),
    profit: once(() => getProfitabilityReport({ month: currentMonth(scope.tz), grain: "daily", scope })),
    trial: once(() => getTrialToPlanConversion(scope)),
  };
}
type Sources = ReturnType<typeof overviewSources>;

export const overviewUnit = (scope: AnalyticsScope) => grainUnitForRange(scope.fromMs, scope.toMs, scope.tz);

export async function overviewStats(sources: Sources, sp: AnalyticsSearchParams): Promise<StatWire[]> {
  const { scope } = sources;
  const money = await getMoneyFormatter();
  const [revenue, activePlans, customers, complaints, profit, trialConv] = await Promise.all([
    sources.report(),
    countOrders(scope, { status: ["active"] }),
    countCustomers(scope),
    getComplaintKpis(scope),
    sources.profit(),
    sources.trial(),
  ]);
  const paid = paymentsHref(scope, { statuses: PAID, methods: scope.extra.method, basis: "money" });
  const complaintFilters = scopeToComplaintFilters(scope);
  return [
        {
          label: "Net revenue",
          value: money(revenue.kpis.netRevenue),
          hint: `${DATE_BASIS_LABEL.money} · ex tax & surcharge`,
          href: paid,
          badge: "Settled",
          badgeTone: "neutral",
        },
        {
          label: "Discounts",
          value: money(revenue.kpis.discounts),
          hint: revenue.kpis.discountRatePct == null ? "No sales in range" : `Taken off list price · ${DATE_BASIS_LABEL.money}`,
          href: analyticsHref("/dashboard/analytics/revenue", sp),
          badge: "Given",
          badgeTone: "brand",
          footnote: revenue.kpis.discountRatePct == null ? undefined : { label: "Share of list price", value: `${revenue.kpis.discountRatePct}%` },
        },
        {
          label: "Net profit",
          value: money(profit.kpis.profit),
          hint: `Under current cost assumptions · ${DATE_BASIS_LABEL.deliveries}`,
          href: analyticsHref("/dashboard/analytics/profitability", sp),
          tone: profit.kpis.profit < 0 ? "bad" : "ok",
          badge: profit.kpis.profit < 0 ? "Below target" : "Net",
          badgeTone: profit.kpis.profit < 0 ? "warn" : "ok",
        },
        {
          label: "Active subscriptions",
          value: activePlans,
          hint: `Active orders · ${DATE_BASIS_LABEL.orders}`,
          href: ordersDrillHref(scope, { status: ["active"] }),
          badge: "Active",
          badgeTone: "ok",
        },
        {
          label: "Trial → Plan",
          value: trialConv.conversionRatePct == null ? "—" : `${trialConv.conversionRatePct}%`,
          hint:
            trialConv.eligible === 0
              ? trialConv.open > 0
                ? `${trialConv.open} still open`
                : "No trials decided in range"
              : `Converted by plan booking date; lost when the ${trialConv.windowDays}-day window closed (same rule as Renewals)${trialConv.open > 0 ? ` · ${trialConv.open} still open` : ""}`,
          href: analyticsHref("/dashboard/analytics/customers", sp),
          badge: "Conversion",
          badgeTone: "brand",
          footnote: trialConv.eligible === 0 ? undefined : { label: "Converted", value: `${trialConv.converted} of ${trialConv.eligible}` },
        },
        {
          label: "Customers",
          value: customers,
          hint: `Distinct people with an order · ${DATE_BASIS_LABEL.orders}`,
          href: analyticsHref("/dashboard/analytics/customers", sp),
          badge: "People",
          badgeTone: "neutral",
        },
        {
          label: "Open tickets",
          value: complaints.open,
          href: complaintHref("/dashboard/tickets", {
            ...complaintFilters,
            statuses: [...OPEN_STATUSES],
          }),
          hint: `Not yet resolved · ${DATE_BASIS_LABEL.tickets}`,
          tone: complaints.open > 0 ? "warn" : undefined,
          badge: "Open",
          badgeTone: complaints.open > 0 ? "warn" : "neutral",
        },
        {
          label: "Total tickets",
          value: complaints.total,
          hint: `Complaints · ${DATE_BASIS_LABEL.tickets}`,
          href: complaintHref("/dashboard/tickets", complaintFilters),
          badge: "In range",
          badgeTone: "neutral",
        },
  ];
}

export const overviewTrend = async (sources: Sources) => (await sources.report()).trend;

export const overviewCohort = async ({ scope }: Sources) => (await getRevenueCohortMix(scope)).slices.map((s) => ({ label: s.label, value: s.amount }));

export const overviewTrial = (sources: Sources) => sources.trial();

export async function overviewStatus({ scope }: Sources) {
  const rows = await getSubscriptionMix(scope);
  return rows.map((r) => ({ label: r.status, value: r.n, tone: ORDER_TONE[r.key] ?? ("chart" as const), href: ordersDrillHref(scope, { status: [r.key] }) }));
}

/** Null when the range is too long to show day by day. */
export async function overviewScorecard(sources: Sources) {
  const { scope } = sources;
  const rows = await getDailyScorecard(scope, { profit: await sources.profit() });
  if (!rows) return null;
  const ordersByDay = await getOrderCostsByDay(scope, isoDateInZone(scope.fromMs, scope.tz), isoDateInZone(scope.toMs, scope.tz));
  return { rows, ordersByDay };
}
