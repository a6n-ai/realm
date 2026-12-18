import { ORDER_TONE } from "@/components/dashboard/analytics/status-tones";
import type { getComplaintKpis } from "@/lib/analytics/complaints.service";
import type { getSubscriptionMix } from "@/lib/analytics/customers.service";
import { ordersDrillHref, paymentsHref } from "@/lib/analytics/drill";
import type { countCustomers, countOrders } from "@/lib/analytics/metrics/orders";
import type { getOrderCostsByDay } from "@/lib/analytics/order-weeks.service";
import type { getDailyScorecard, getTrialToPlanConversion } from "@/lib/analytics/overview.service";
import type { getProfitabilityReport } from "@/lib/analytics/profitability.service";
import { grainUnitForRange } from "@/lib/analytics/revenue";
import type { getRevenueCohortMix, getRevenueReport } from "@/lib/analytics/revenue.service";
import { DATE_BASIS_LABEL, type AnalyticsScope } from "@/lib/analytics/scope-types";
import { analyticsHref, type AnalyticsSearchParams } from "@/lib/analytics/shared-filter-params";
import { currentMonth } from "@/lib/dates/epoch-window";
import { PAID } from "@/lib/payments/status";
import type { getMoneyFormatter } from "@/lib/settings";
import { complaintHref, scopeToComplaintFilters } from "@/lib/support/complaint-filters.pure";
import { OPEN_STATUSES } from "@/lib/support/ticket-status";
import { isoDateInZone } from "@foundry/commons/util/dates";
import { once } from "./once";
import type { StatWire } from "./stat-wire";

/** What this page reads, so one body of logic serves both the Postgres and the D1 store. */
export type Deps = {
  countCustomers: typeof countCustomers;
  countOrders: typeof countOrders;
  getComplaintKpis: typeof getComplaintKpis;
  getDailyScorecard: typeof getDailyScorecard;
  getMoneyFormatter: typeof getMoneyFormatter;
  getOrderCostsByDay: typeof getOrderCostsByDay;
  getProfitabilityReport: typeof getProfitabilityReport;
  getRevenueCohortMix: typeof getRevenueCohortMix;
  getRevenueReport: typeof getRevenueReport;
  getSubscriptionMix: typeof getSubscriptionMix;
  getTrialToPlanConversion: typeof getTrialToPlanConversion;
};


// The caller has already passed the tab's permissions.
function overviewSources(d: Deps, scope: AnalyticsScope) {
  return {
    scope,
    report: once(() => d.getRevenueReport(scope)),
    profit: once(() => d.getProfitabilityReport({ month: currentMonth(scope.tz), grain: "daily", scope })),
    trial: once(() => d.getTrialToPlanConversion(scope)),
  };
}
type Sources = ReturnType<typeof overviewSources>;

const overviewUnit = (d: Deps, scope: AnalyticsScope) => grainUnitForRange(scope.fromMs, scope.toMs, scope.tz);

async function overviewStats(d: Deps, sources: Sources, sp: AnalyticsSearchParams): Promise<StatWire[]> {
  const { scope } = sources;
  const money = await d.getMoneyFormatter();
  const [revenue, activePlans, customers, complaints, profit, trialConv] = await Promise.all([
    sources.report(),
    d.countOrders(scope, { status: ["active"] }),
    d.countCustomers(scope),
    d.getComplaintKpis(scope),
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

const overviewTrend = async (d: Deps, sources: Sources) => (await sources.report()).trend;

const overviewCohort = async (d: Deps, { scope }: Sources) => (await d.getRevenueCohortMix(scope)).slices.map((s) => ({ label: s.label, value: s.amount }));

const overviewTrial = (d: Deps, sources: Sources) => sources.trial();

async function overviewStatus(d: Deps, { scope }: Sources) {
  const rows = await d.getSubscriptionMix(scope);
  return rows.map((r) => ({ label: r.status, value: r.n, tone: ORDER_TONE[r.key] ?? ("chart" as const), href: ordersDrillHref(scope, { status: [r.key] }) }));
}

/** Null when the range is too long to show day by day. */
async function overviewScorecard(d: Deps, sources: Sources) {
  const { scope } = sources;
  const rows = await d.getDailyScorecard(scope, { profit: await sources.profit() });
  if (!rows) return null;
  const ordersByDay = await d.getOrderCostsByDay(scope, isoDateInZone(scope.fromMs, scope.tz), isoDateInZone(scope.toMs, scope.tz));
  return { rows, ordersByDay };
}

/** The page's data over whichever store `deps` read. */
export const overviewWith = (d: Deps) => {
  const bind = <A extends unknown[], R>(f: (d: Deps, ...a: A) => R) => (...a: A): R => f(d, ...a);
  return {
    overviewSources: bind(overviewSources),
    overviewUnit: bind(overviewUnit),
    overviewStats: bind(overviewStats),
    overviewTrend: bind(overviewTrend),
    overviewCohort: bind(overviewCohort),
    overviewTrial: bind(overviewTrial),
    overviewStatus: bind(overviewStatus),
    overviewScorecard: bind(overviewScorecard),
  };
};
