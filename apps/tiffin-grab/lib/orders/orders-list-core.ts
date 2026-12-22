import type { Bound } from "@/lib/runtime/bound";
import { formatMoney, zonedDateIso } from "@foundry/commons";
import { and, between, eq } from "@foundry/commons/model/condition";
import { addDaysIso } from "@foundry/commons/util/dates";
import type { Option } from "@foundry/design-system";
import { parseSort } from "@foundry/design-system/list-sort";
import { orderFormCatalog } from "@/app/(dashboard)/dashboard/_order/order-form-catalog";
import { buildOrdersSpec, STARTS_DAYS, STARTS_FIELD } from "@/app/(dashboard)/dashboard/orders/orders-spec";
import { parseFilterState } from "@/components/ds";
import type { can } from "@/lib/auth/guards.d1";
import type { loadCatalogSnapshot } from "@/lib/wire/public-site.d1";
import { RECOMMENDATION_LIMIT } from "@/lib/dashboard/recommendation-limit";
import { requestNow } from "@/lib/dates/request-now";
import { filterMissedRows, MISSED_WHY } from "@/lib/deliveries/missed-filter";
import type { countMissedDeliveries, listMissedDeliveries } from "@/lib/deliveries/missed-deliveries.service.d1";
import type { listActiveLeadSources } from "@/lib/inquiries/lead-sources.service.d1";
import type { withDefaultMonth, withListDates } from "@/lib/list/default-month";
import { ordersListHref } from "@/lib/list/orders-drill";
import { ALL_OWNERS, ME, resolveOwnerParam } from "@/lib/list/presets";
import type { nextOrder, orderQueueCount, upNextOrders, OrderQueueScope } from "@/lib/orders/next-order.service.d1";
import type { listOrdersPage } from "@/lib/orders/orders-list.d1";
import type { getFreeTiffinStats, getLookOutStats, getOrdersOverview, getPaymentReviewStats } from "@/lib/orders/orders-stats.service.d1";
import type { countFreeTiffinOrders, countPaymentReviewOrders, FreeTiffinRange } from "@/lib/orders/queries.d1";
import { orderStatusFilter } from "@/lib/orders/status-pills";
import type { planCostsForOrders } from "@/lib/pricing/meal-cost.d1";
import type { getAppSettings } from "@/lib/wire/settings.d1";
import type { Visible } from "@/lib/tenant/org-scope";

/** What the Orders page reads, so one body of logic serves both the Postgres and the D1 store. */
export type OrdersListDeps = {
  viewerId(): Promise<string | undefined>;
  visibleOrgs(): Promise<Visible>;
  can(perms: Parameters<typeof can>[0]): Promise<boolean>;
  settings(): Promise<Pick<Awaited<ReturnType<typeof getAppSettings>>, "timezone" | "currency" | "defaultCountry">>;
  withListDates: typeof withListDates;
  withDefaultMonth: typeof withDefaultMonth;
  countMigratedWaiting(): Promise<number>;
  countLookOutOrders(visible: Visible): Promise<number>;
  countMissedDeliveries: Bound<typeof countMissedDeliveries>;
  listMissedDeliveries: Bound<typeof listMissedDeliveries>;
  countPaymentReviewOrders: Bound<typeof countPaymentReviewOrders>;
  countFreeTiffinOrders: Bound<typeof countFreeTiffinOrders>;
  getLookOutStats: Bound<typeof getLookOutStats>;
  getPaymentReviewStats: Bound<typeof getPaymentReviewStats>;
  getFreeTiffinStats: Bound<typeof getFreeTiffinStats>;
  getOrdersOverview: Bound<typeof getOrdersOverview>;
  nextOrder: Bound<typeof nextOrder>;
  orderQueueCount: Bound<typeof orderQueueCount>;
  upNextOrders: Bound<typeof upNextOrders>;
  listOrdersPage: Bound<typeof listOrdersPage>;
  planCostsForOrders: Bound<typeof planCostsForOrders>;
  loadOrderFilterOptions(visible: Visible): Promise<{ planOptions: Option[]; sizeOptions: Option[]; zoneOptions: Option[]; orgOptions: Option[]; frequencyOptions: Option[] }>;
  loadOwnerOptions(visible: Visible): Promise<Option[]>;
  listActiveLeadSources: Bound<typeof listActiveLeadSources>;
  loadCatalogSnapshot(): ReturnType<typeof loadCatalogSnapshot>;
  enabledCategories(): Promise<{ key: string; label: string; tuUnitType: string; tuUnitSize: string | number; tuUnitLabel: string }[]>;
  planKeysByCategoryKey(): Promise<Map<string, string[]>>;
};

// The Orders page's data, shared by both apps. The page guard (order:read) stays in each app;
// the payment view (finance:read), plan costs (analytics:read) and start/missed controls (order:manage) are gated here.

type Search = Record<string, string | undefined>;

const refusedPayment = async (d: OrdersListDeps, search: Search) => search.view === "payment" && !(await d.can({ finance: ["read"] }));

// Value and label only: the shared option type also allows markup and internal ids, which cannot cross the wire.
const plain = (options: { value: unknown; label: unknown }[]) => options.map((o) => ({ value: String(o.value), label: String(o.label) }));

/** WordPress plans still waiting to be started; 0 for anyone who could not start them. */
async function migratedWaiting(d: OrdersListDeps) {
  return (await d.can({ order: ["manage"] })) ? d.countMigratedWaiting() : 0;
}

async function orderViewCounts(d: OrdersListDeps, search: Search) {
  const [visible, showPayment, sp] = await Promise.all([d.visibleOrgs(), d.can({ finance: ["read"] }), d.withListDates(search)]);
  const [lookOutCount, missedCount, paymentReviewCount, freeCount] = await Promise.all([
    d.countLookOutOrders(visible),
    d.countMissedDeliveries(visible),
    showPayment ? d.countPaymentReviewOrders(visible) : 0,
    d.countFreeTiffinOrders(visible, sp),
  ]);
  return { lookOutCount, missedCount, paymentReviewCount, freeCount, showPayment };
}

export type OrderStatIcon = "package" | "wallet" | "review" | "overdue" | "gift" | "delivered" | "truck" | "missed" | "dateOff" | "customers" | "flag" | "running" | "calendar" | "activity" | "renewal" | "cancelled";

export type OrderStat = {
  icon: OrderStatIcon;
  label: string;
  value: string | number;
  hint: string;
  href?: string;
  tone?: "bad";
  delta?: { now: number; before: number; good: "up" | "down" };
};

/**
 * The Free tiffins cards follow the date range: free tiffins delivered so far inside it, the same count as
 * Analytics → Revenue. The list and its count go by order creation date, like the other lists. The work-queue tabs (Look out for, Payment review, Missed) stay on every date.
 */
async function freeRange(d: OrdersListDeps, search: Search, timezone: string, today: string): Promise<FreeTiffinRange> {
  const sp = await d.withDefaultMonth(search);
  const to = zonedDateIso(Number(sp.to), timezone);
  return { from: zonedDateIso(Number(sp.from), timezone), to: to < today ? to : today };
}

async function orderStats(d: OrdersListDeps, search: Search): Promise<{ kind: "refused" } | { kind: "cards"; cards: OrderStat[] }> {
  if (await refusedPayment(d, search)) return { kind: "refused" };
  const sp = await d.withDefaultMonth(search);
  const range = { from: Number(sp.from), to: Number(sp.to) };
  const visible = await d.visibleOrgs();
  const cards = (list: OrderStat[]) => ({ kind: "cards" as const, cards: list });
  const view = search.view;
  const finance = await d.can({ finance: ["read"] });
  if (view === "lookout") {
    const l = await d.getLookOutStats(visible, range, { hidePayments: !finance });
    return cards([
      { label: "Flagged orders", value: l.flagged, icon: "flag", hint: "Every date", href: ordersListHref({}, { view: "lookout" }) },
      { label: "Running", value: l.running, icon: "running", hint: "Flagged and active or paused", href: ordersListHref({}, { view: "lookout", status: "running", clearDates: true }) },
      ...(finance ? [{ label: "Unpaid", value: l.unpaid, icon: "wallet" as const, hint: "Flagged with a payment still due" }] : []),
      { label: "Flagged this range", value: l.inRange, icon: "calendar", hint: "Flagged inside the date range" },
    ]);
  }
  if (view === "payment") {
    const [count, p, { currency }] = await Promise.all([d.countPaymentReviewOrders(visible), d.getPaymentReviewStats(visible), d.settings()]);
    return cards([
      { label: "Orders", value: count, icon: "package", hint: "Waiting on a payment", href: ordersListHref({}, { view: "payment" }) },
      { label: "Amount owed", value: formatMoney(p.owed, currency), icon: "wallet", hint: "Across their open payments" },
      { label: "Needs review", value: p.needsReview, icon: "review", hint: "Claimed, staff to verify" },
      { label: "Overdue", value: p.overdue, icon: "overdue", hint: "Awaiting payment over 3 days", ...(p.overdue > 0 ? { tone: "bad" as const } : {}) },
    ]);
  }
  if (view === "free") {
    const { timezone } = await d.settings();
    const today = zonedDateIso(requestNow(), timezone);
    const [count, f] = await Promise.all([
      d.countFreeTiffinOrders(visible, await d.withListDates(search)),
      d.getFreeTiffinStats(visible, await freeRange(d, search, timezone, today), today),
    ]);
    return cards([
      { label: "Orders", value: count, icon: "gift", hint: "Created in the range, given free tiffins", href: ordersListHref(sp, { view: "free" }) },
      { label: "Free tiffins delivered", value: f.delivered, icon: "delivered", hint: "In the date range, up to today" },
      { label: "Still to deliver", value: f.toDeliver, icon: "truck", hint: "Scheduled after today" },
    ]);
  }
  if (view === "missed") {
    const rows = await d.listMissedDeliveries(visible);
    return cards([
      { label: "Missed days", value: rows.length, icon: "missed", hint: "Every date", href: ordersListHref({}, { view: "missed" }) },
      { label: "Orders hit", value: new Set(rows.map((r) => r.orderPublicId)).size, icon: "customers", hint: "Distinct orders" },
      ...(Object.entries(MISSED_WHY) as [keyof typeof MISSED_WHY, string][]).map(([kind, label]) => ({
        label,
        value: rows.filter((r) => r.kind === kind).length,
        icon: "dateOff" as const,
        hint: "Missed days",
        href: `/dashboard/orders?view=missed&why=${kind}`,
      })),
    ]);
  }
  const o = await d.getOrdersOverview(range, visible);
  const dates = { from: sp.from, to: sp.to };
  const pct = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : "—");
  return cards([
    {
      label: "New orders",
      value: o.newOrders.count,
      icon: "package",
      hint: `${o.newOrders.count - o.newOrders.returning} first-time · ${o.newOrders.returning} returning`,
      delta: { now: o.newOrders.count, before: o.newOrders.prevCount, good: "up" },
      href: ordersListHref(dates, { status: "booked" }),
    },
    {
      label: "Starting soon",
      value: o.startingSoon.count,
      icon: "calendar",
      hint: ["Next 7 days", ...(finance ? [`${o.startingSoon.unpaid} unpaid`] : []), `${o.startingSoon.waitlisted} waitlisted`].join(" · "),
      href: ordersListHref({}, { status: "soon", starts: "7", clearDates: true }),
    },
    { label: "Running plans", value: o.running.count, icon: "activity", hint: `${o.running.trials} on trial · right now`, href: ordersListHref({}, { status: "running", clearDates: true }) },
    {
      label: "Renewal rate",
      value: pct(o.renewals.renewed, o.renewals.ended),
      icon: "renewal",
      hint: `${o.renewals.renewed} of ${o.renewals.ended} plans that ended booked again`,
      // Rate over a cohort — drill to the Renewals desk rather than inventing a list facet.
      href: "/dashboard/renewals",
    },
    {
      label: "Cancelled",
      value: o.cancelled.count,
      icon: "cancelled",
      hint: `${o.cancelled.prevCount} in the previous period`,
      delta: { now: o.cancelled.count, before: o.cancelled.prevCount, good: "down" },
      href: ordersListHref(dates, { cancelledAt: true }),
    },
  ]);
}

/** The card's own owner param is set on top of the list's, so the list keeps its filters. */
function hrefWith(search: Search, changes: Record<string, string | null>): string {
  const next = new URLSearchParams();
  for (const [k, v] of Object.entries(search)) if (typeof v === "string" && !(k in changes)) next.set(k, v);
  for (const [k, v] of Object.entries(changes)) if (v != null) next.set(k, v);
  const qs = next.toString();
  return qs ? `/dashboard/orders?${qs}` : "/dashboard/orders";
}

/** The Next order grid: the order to act on for the owner, then the ones after it. */
async function nextOrderData(d: OrdersListDeps, search: Search) {
  const { timezone, currency } = await d.settings();
  const now = requestNow();
  const today = zonedDateIso(now, timezone);
  const orderOwner = search.orderOwner ?? ME;
  const owner = resolveOwnerParam(orderOwner, await d.viewerId());
  const finance = await d.can({ finance: ["read"] });
  const scope: OrderQueueScope = { visible: await d.visibleOrgs(), condition: owner ? eq("owner", owner) : undefined, hidePayments: !finance };
  const [owners, queueCount] = await Promise.all([d.loadOwnerOptions(await d.visibleOrgs()), d.orderQueueCount(scope, today)]);
  const row = await d.nextOrder(scope, today);
  const upNext = row ? await d.upNextOrders(scope, today, row.publicId, RECOMMENDATION_LIMIT - 1) : [];
  return {
    row,
    upNext,
    currency,
    now,
    queueCount,
    owner: {
      current: orderOwner,
      options: [{ value: ME, label: "Me" }, { value: ALL_OWNERS, label: "All owners" }, ...plain(owners)].map((o) => ({ ...o, href: hrefWith(search, { orderOwner: o.value }) })),
    },
    attentionHref: hrefWith(search, { view: finance ? "payment" : "lookout", orderOwner: null }),
    attentionLabel: finance ? "Waiting on payment" : "Look out for",
  };
}

/** The list under the tabs. Each app also queues the unpaid-checkout sweep after answering. */
async function orderListData(d: OrdersListDeps, search: Search) {
  if (await refusedPayment(d, search)) return { kind: "refused" as const };
  const [visible, { timezone }] = await Promise.all([d.visibleOrgs(), d.settings()]);
  const todayIso = zonedDateIso(requestNow(), timezone);
  if (search.view === "missed") {
    const [all, isAdmin] = await Promise.all([d.listMissedDeliveries(visible), d.can({ order: ["manage"] })]);
    return { kind: "missed" as const, rows: filterMissedRows(all, search, todayIso), anyMissed: all.length > 0, isAdmin, today: todayIso };
  }
  const lookOutOnly = search.view === "lookout";
  const paymentReview = search.view === "payment";
  const freeTiffins = search.view === "free";
  const cancelledAt = search.cancelledAt === "1";
  // Running / starting-soon KPIs are "right now"; cancel-dated lists use activity time, not createdAt.
  const datesAll = search.dates === "all" && !search.from && !search.to && !search.range;
  const ignoreCreatedAt =
    datesAll ||
    lookOutOnly ||
    paymentReview ||
    search.missed === "yes" ||
    cancelledAt ||
    search.status === "running" ||
    search.status === "soon";
  // A flagged, unpaid or missed-day order stays on its tab however old it is. The date picker
  // writes the current month onto every URL, so the bounds are dropped here, not just left unset.
  const sp: Search = ignoreCreatedAt ? { ...search, from: undefined, to: undefined } : await d.withListDates(search);
  const cancelRange = cancelledAt ? await d.withDefaultMonth(search) : null;
  const sort = parseSort(
    sp,
    ["name", "status", "start", "total", "created"],
    // The Look out for tab leads with the newest flag, however old the order is.
    lookOutOnly ? { column: "flagged", dir: "desc" } : { column: "created", dir: "desc" },
  );

  const [filterOptions, ownerOptions] = await Promise.all([d.loadOrderFilterOptions(visible), d.loadOwnerOptions(visible)]);
  const options = {
    planOptions: plain(filterOptions.planOptions),
    sizeOptions: plain(filterOptions.sizeOptions),
    zoneOptions: plain(filterOptions.zoneOptions),
    orgOptions: plain(filterOptions.orgOptions),
    frequencyOptions: plain(filterOptions.frequencyOptions),
    ownerOptions: plain(ownerOptions),
  };

  // "missed" / "starts" / "cancelledAt" aren't plain orders columns: strip before parseFilterState.
  const missedOnly = sp.missed === "yes";
  // "starts" is relative to today in the app timezone, so it is built here rather than by parseFilterState.
  const startsDays = STARTS_DAYS.find((d) => String(d) === sp[STARTS_FIELD]);
  // N calendar days inclusive of today: starts=7 → today..today+6 (Starting soon KPI).
  const startsEnd = startsDays == null ? null : startsDays === 0 ? todayIso : addDaysIso(todayIso, startsDays - 1);
  const startsCond = startsEnd != null ? between("startDate", todayIso, startsEnd) : null;
  const { sp: filterSp, extra } = orderStatusFilter({ ...sp, missed: undefined, cancelledAt: undefined, [STARTS_FIELD]: undefined });
  const { condition, page } = parseFilterState(buildOrdersSpec(options), filterSp);
  const extras = [extra, startsCond].filter((c) => c != null);
  const finalCondition = extras.length ? and(...[condition, ...extras].filter((c) => c != null)) : condition;

  const finance = await d.can({ finance: ["read"] });
  const result = await d.listOrdersPage(finalCondition, page, sort, visible, {
    hidePayments: !finance,
    lookOutOnly,
    paymentReview,
    freeTiffins,
    missedAsOf: missedOnly ? todayIso : undefined,
    cancelledInRange: cancelRange?.from != null && cancelRange.to != null ? { from: Number(cancelRange.from), to: Number(cancelRange.to) } : undefined,
  });

  // Internal cost is analytics data: computed (and sent) only for staff who may see it.
  const costs = (await d.can({ analytics: ["read"] })) ? await d.planCostsForOrders(result.items.map((o) => o.publicId)) : null;

  return {
    kind: "list" as const,
    options,
    rows: finance ? result.items : result.items.map((o) => ({ ...o, paymentStatus: null })),
    costs,
    total: result.total,
    page: page.page,
    size: page.size,
    sort,
    lookOutView: lookOutOnly,
    paymentReviewView: paymentReview,
    freeTiffinsView: freeTiffins,
  };
}

async function newOrderData(d: OrdersListDeps) {
  const [{ defaultCountry, currency }, sources, catalog, slots, planKeys] = await Promise.all([
    d.settings(),
    d.listActiveLeadSources(),
    d.loadCatalogSnapshot(),
    d.enabledCategories(),
    d.planKeysByCategoryKey(),
  ]);
  return {
    defaultCountry,
    sources,
    catalog: orderFormCatalog(catalog),
    currency,
    categories: slots.map((s) => ({ key: s.key, label: s.label, tuUnitType: s.tuUnitType, tuUnitSize: Number(s.tuUnitSize), tuUnitLabel: s.tuUnitLabel, planKeys: planKeys.get(s.key) ?? [] })),
  };
}

async function ordersPageData(d: OrdersListDeps, search: Search) {
  const [waiting, counts, stats, next, list, newOrder] = await Promise.all([
    migratedWaiting(d),
    orderViewCounts(d, search),
    orderStats(d, search),
    nextOrderData(d, search),
    orderListData(d, search),
    newOrderData(d),
  ]);
  return { migratedWaiting: waiting, counts, stats, next, list, newOrder };
}

/** The Orders page's data over whichever store `deps` read. */
export const ordersListWith = (d: OrdersListDeps) => ({
  migratedWaiting: () => migratedWaiting(d),
  orderViewCounts: (search: Search) => orderViewCounts(d, search),
  orderStats: (search: Search) => orderStats(d, search),
  nextOrderData: (search: Search) => nextOrderData(d, search),
  orderListData: (search: Search) => orderListData(d, search),
  newOrderData: () => newOrderData(d),
  ordersPageData: (search: Search) => ordersPageData(d, search),
});
