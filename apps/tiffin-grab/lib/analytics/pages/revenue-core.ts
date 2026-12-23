import type { Bound } from "@/lib/runtime/bound";
import { slotTone, topWithOther, type Tone } from "@/components/dashboard/analytics/chart-math";
import { calendarSkeletonHeight } from "@/lib/analytics/calendar-height";
import { discountLogsHref, freeTiffinOrdersHref, paymentsHref } from "@/lib/analytics/drill";
import { REVIEW_REASON_LABEL } from "@/lib/analytics/metrics/needs-review.pure";
import type { needsReviewRows } from "@/lib/analytics/metrics/needs-review.d1";
import { grainUnitForRange, type DiscountLine, type DiscountSource } from "@/lib/analytics/revenue";
import type { getRevenueReport } from "@/lib/analytics/revenue.service.d1";
import { DATE_BASIS_LABEL, type AnalyticsScope } from "@/lib/analytics/scope-types";
import { requestNow } from "@/lib/dates/request-now";
import { PAID } from "@/lib/payments/status";
import type { getMoneyFormatter } from "@/lib/wire/settings.d1";
import { isoDateInZone, isoToUtcDate } from "@foundry/commons/util/dates";
import { round2 } from "@foundry/commons/util/money";
import { once } from "./once";
import type { StatWire } from "./stat-wire";

/** What this page reads, so one body of logic serves both the Postgres and the D1 store. */
export type Deps = {
  getMoneyFormatter: typeof getMoneyFormatter;
  getRevenueReport: Bound<typeof getRevenueReport>;
  needsReviewRows: Bound<typeof needsReviewRows>;
};


// The caller has already passed finance:read.
const RANGE_LABEL = new Intl.DateTimeFormat("en-CA", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

function rangeLabel(from: string, to: string) {
  const a = RANGE_LABEL.format(isoToUtcDate(from));
  const b = RANGE_LABEL.format(isoToUtcDate(to));
  return a === b ? a : `${a} – ${b}`;
}

const STATUS_TONE: Record<string, Tone> = {
  paid: "success",
  simulated_paid: "muted",
  awaiting_payment: "warning",
  pending_verification: "c2",
  pending: "muted",
  rejected: "destructive",
  refunded: "muted",
};

// Fixed slots so a method or discount source keeps its colour whatever its rank in the range.
const METHOD_SLOTS = ["stripe", "etransfer", "cash", "manual"];
const DISCOUNT_SLOTS = ["catalog", "coupon", "staff", "coins"];

const SOURCE_LABEL: Record<DiscountSource, string> = {
  catalog: "Plan discount",
  coupon: "Coupon",
  coins: "Wallet",
  staff: "Coupon",
  other: "Discount",
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function revenueSources(d: Deps, scope: AnalyticsScope) {
  return { scope, report: once(() => d.getRevenueReport(scope)) };
}
type Sources = ReturnType<typeof revenueSources>;

const revenueLayout = (d: Deps, scope: AnalyticsScope) => ({ unit: grainUnitForRange(scope.fromMs, scope.toMs, scope.tz), calendarHeight: calendarSkeletonHeight(scope) });

function links(scope: AnalyticsScope) {
  const methods = scope.extra.method ?? [];
  return (statuses: readonly string[] = PAID, only: readonly string[] = methods) => paymentsHref(scope, { statuses, methods: only, basis: "money" });
}

async function revenueRange(d: Deps, { report }: Sources) {
  const { from, to } = await report();
  return rangeLabel(from, to);
}

async function revenueKpis(d: Deps, { scope, report }: Sources): Promise<StatWire[]> {
  const money = await d.getMoneyFormatter();
  const { kpis: k, free } = await report();
  const href = links(scope);
  const paid = href();
  const basis = DATE_BASIS_LABEL.money;
  return [
    {
      label: "Net revenue",
      value: money(k.netRevenue),
      hint: `${basis} · ex tax & surcharge`,
      href: paid,
      badge: "Settled",
      badgeTone: "ok",
    },
    {
      label: "Discounts",
      value: money(k.discounts),
      hint: k.discountRatePct == null ? "No sales in range" : `${k.discountRatePct}% of list price · ${basis}`,
      href: discountLogsHref(scope),
      badge: "Given",
      badgeTone: "brand",
    },
    {
      label: "Tax held",
      value: money(k.tax),
      hint: `Owed to the government, not revenue · ${basis}`,
      href: paid,
      badge: "Tax",
      badgeTone: "neutral",
    },
    {
      label: "Refunded",
      value: money(k.refunds),
      tone: k.refunds > 0 ? "warn" : undefined,
      hint: "By refund date",
      note:
        k.unlinkedRefunds > 0
          ? `${k.unlinkedRefunds} ${k.unlinkedRefunds === 1 ? "refund" : "refunds"} not linked to a payment ${k.unlinkedRefunds === 1 ? "is" : "are"} not deducted`
          : undefined,
      badge: "Refunds",
      badgeTone: k.refunds > 0 ? "warn" : "neutral",
    },
    {
      label: "Net collected",
      value: money(k.netCollected),
      hint: k.refunds > 0 ? `${money(k.gross)} received − ${money(k.refundsExSurcharge)} refunded` : `Payments incl. tax, ${basis}`,
      href: paid,
      badge: "Cash",
      badgeTone: "ok",
    },
    {
      label: "Awaiting payment",
      value: money(k.pendingAmount),
      tone: k.pendingCount > 0 ? "warn" : undefined,
      hint: `${k.pendingCount} ${k.pendingCount === 1 ? "payment" : "payments"} not yet verified · ${basis}`,
      href: href(["awaiting_payment", "pending_verification"]),
      badge: "Pending",
      badgeTone: k.pendingCount > 0 ? "warn" : "neutral",
    },
    {
      label: "Avg order value",
      value: k.avgOrderValue == null ? "—" : money(k.avgOrderValue),
      hint: `${k.orders} settled ${k.orders === 1 ? "order" : "orders"}, ex tax & surcharge, after refunds · ${basis}`,
      href: paid,
      badge: "Average",
      badgeTone: "brand",
    },
    {
      label: "Free tiffins",
      value: money(free.amount),
      hint: `${plural(free.count, "tiffin", "tiffins")} on ${plural(free.orders, "order", "orders")} · ${DATE_BASIS_LABEL.deliveries} · ${free.notValued} not valued (no stored price)`,
      href: freeTiffinOrdersHref(scope),
      badge: "Given away",
      badgeTone: "neutral",
    },
  ];
}

const revenueTrend = async (d: Deps, { report }: Sources) => (await report()).trend;

async function revenueCalendar(d: Deps, { scope, report }: Sources) {
  const { from, to, daily } = await report();
  return { from, to, today: isoDateInZone(requestNow(), scope.tz), days: daily.map((d) => ({ date: d.iso, value: d.net })) };
}

async function revenueOwed(d: Deps, { report }: Sources) {
  const { kpis: k } = await report();
  return { collected: k.netCollected, owed: k.pendingAmount };
}

async function revenueStatuses(d: Deps, { scope, report }: Sources) {
  const href = links(scope);
  return (await report()).byStatus.map((s) => ({ label: s.label, value: s.amount, tone: STATUS_TONE[s.status] ?? ("muted" as const), href: href([s.status]) }));
}

async function revenueMethods(d: Deps, { scope, report }: Sources) {
  const href = links(scope);
  return (await report()).byMethod.map((m) => ({ key: m.key, label: m.method, value: m.amount, tone: slotTone(m.key, METHOD_SLOTS), href: href(PAID, [m.key]) }));
}

async function revenueDiscounts(d: Deps, { report }: Sources) {
  const money = await d.getMoneyFormatter();
  const { discounts } = await report();
  const staff = discounts.find((d) => d.source === "staff");
  const meta = (d: DiscountLine) =>
    `${SOURCE_LABEL[d.source]} · ${plural(d.orders, "order", "orders")}${d.codes ? ` · ${plural(d.codes.length, "employee", "employees")}` : ""}`;
  return {
    total: money(discounts.reduce((s, d) => s + d.amount, 0)),
    parts: discounts.map((d) => ({ label: d.label, value: d.amount, tone: slotTone(d.source, DISCOUNT_SLOTS) })),
    list: topWithOther(
      discounts.map((d) => ({ label: d.label, amount: d.amount, meta: meta(d) })),
      "label",
      "amount",
    ).map((d) => ({
      label: String(d.label),
      value: Number(d.amount),
      aside: money(Number(d.amount)),
      meta: d.meta == null ? undefined : String(d.meta),
      codes: staff && d.label === staff.label && staff.codes ? staff.codes.map((c) => ({ name: c.name, line: `${c.name} — ${money(c.amount)} · ${plural(c.orders, "order", "orders")}` })) : undefined,
    })),
  };
}

async function revenueFree(d: Deps, { report }: Sources) {
  const money = await d.getMoneyFormatter();
  const { free } = await report();
  // Already ranked by count; fold the tail like topWithOther, keeping its count and value together.
  const head = free.byReason.length <= 9 ? free.byReason : free.byReason.slice(0, 8);
  const rest = free.byReason.length <= 9 ? [] : free.byReason.slice(8);
  const rows = rest.length
    ? [...head, { reason: "Other", count: rest.reduce((s, r) => s + r.count, 0), amount: round2(rest.reduce((s, r) => s + r.amount, 0)) }]
    : head;
  const valued = free.amount > 0;
  return {
    subtitle: `${plural(free.count, "tiffin", "tiffins")} on ${plural(free.orders, "order", "orders")}`,
    info: `Delivered so far, ${DATE_BASIS_LABEL.deliveries}; future, skipped and paused free days are left out. The Orders Free tiffins tab counts orders over all dates instead. ${free.notValued} not valued (no stored price).`,
    caption: valued ? "free tiffins" : "tiffins",
    label: valued ? money(free.amount) : String(free.count),
    total: valued ? money(free.amount) : plural(free.count, "tiffin", "tiffins"),
    parts: free.byReason.map((r) => ({ label: r.reason, value: r.count })),
    list: rows.map((r) => ({ label: r.reason, value: r.count, aside: r.amount > 0 ? money(r.amount) : "Not valued", meta: plural(r.count, "tiffin", "tiffins") })),
  };
}

async function revenueNeedsReview(d: Deps, { scope }: Sources) {
  const rows = await d.needsReviewRows(scope);
  return rows.map((r) => ({
    id: r.orderPublicId,
    href: `/dashboard/orders/${r.orderPublicId}`,
    deploymentId: r.deploymentId,
    fullName: r.fullName,
    status: r.status,
    paid: r.paid,
    total: r.total,
    diff: r.diff,
    reason: r.reasons.map((x) => REVIEW_REASON_LABEL[x]).join(", "),
  }));
}

/** The page's data over whichever store `deps` read. */
export const revenueWith = (d: Deps) => {
  const bind = <A extends unknown[], R>(f: (d: Deps, ...a: A) => R) => (...a: A): R => f(d, ...a);
  return {
    revenueSources: bind(revenueSources),
    revenueLayout: bind(revenueLayout),
    revenueRange: bind(revenueRange),
    revenueKpis: bind(revenueKpis),
    revenueTrend: bind(revenueTrend),
    revenueCalendar: bind(revenueCalendar),
    revenueOwed: bind(revenueOwed),
    revenueStatuses: bind(revenueStatuses),
    revenueMethods: bind(revenueMethods),
    revenueDiscounts: bind(revenueDiscounts),
    revenueFree: bind(revenueFree),
    revenueNeedsReview: bind(revenueNeedsReview),
  };
};

export type RevenuePage = ReturnType<typeof revenueWith>;
