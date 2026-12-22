import type { Bound } from "@/lib/runtime/bound";
import { zonedDateIso } from "@foundry/commons";
import { addDaysIso, mondayOfIso } from "@foundry/commons/util/dates";
import { deliveryGroup } from "@/app/(dashboard)/dashboard/_overview/delivery-groups";
import { once } from "@/lib/analytics/pages/once";
import type { can } from "@/lib/auth/guards.d1";
import type { foodCategoryRef } from "@/lib/catalog/food-category-ref.d1";
import { zonedRangeMs } from "@/lib/dates/epoch-window";
import { dateQs, rangeParams } from "@/lib/dates/range-params";
import { requestNow } from "@/lib/dates/request-now";
import { parseWeekParam } from "@/lib/deliveries/view/week";
import { formatDateOnly } from "@/lib/format/datetime";
import { ordersListHref } from "@/lib/list/orders-drill";
import type { dayServiceSummary } from "@/lib/menu/daily-labels.service.d1";
import { weekStartFor } from "@/lib/menu/week";
import type { OptimoRouteStatus } from "@/lib/optimoroute/config";
import type { RoutePushStatus } from "@/lib/optimoroute/push-status.types";
import type { DriverLane } from "@/lib/overview/overview.service.d1";
import type { KitchenWeekRow } from "@/lib/overview/kitchen-week";
import type { OverviewSeries } from "@/lib/overview/overview-series.shape";
import { inStatuses, PENDING } from "@/lib/payments/status";
import type { getAppSettings } from "@/lib/wire/settings.d1";
import { noVisibleOrgs, type Visible } from "@/lib/tenant/org-scope.d1";
import type { KitchenCount } from "@/lib/menu/daily-labels.pure";
import type { coversAllOrgs } from "@/lib/today/today.service.d1";
import type { getTodayCountsD1, getTodayQueueD1 } from "@/lib/today/today.service.d1";
import type { TodayCounts } from "@/lib/today/today-core";
import type { ReviewPayment } from "@/lib/today/today-core";
import { isTodayKind, OVERVIEW_KINDS, type TodayKind, type TodayPayment } from "@/lib/today/types";

/** What the Overview reads, so one body of logic serves both the Postgres and the D1 store. `S` is the signed-in session. */
export type OverviewDeps<S extends { user: { email: string } }> = {
  visibleOrgs(session: S): Promise<Visible>;
  can(perms: Parameters<typeof can>[0]): Promise<boolean>;
  settings(): Promise<Pick<Awaited<ReturnType<typeof getAppSettings>>, "timezone" | "cutoffHour">>;
  staffFirstName(email: string): Promise<string | null>;
  coversAllOrgs: Bound<typeof coversAllOrgs>;
  getOverviewSeries(visible: Visible, today: string, now: number): Promise<OverviewSeries>;
  getTodayCounts: Bound<typeof getTodayCountsD1>;
  getTodayQueue: Bound<typeof getTodayQueueD1>;
  listReviewPayments(visible: Visible, limit: number): Promise<ReviewPayment[]>;
  foodCategoryRef: Bound<typeof foodCategoryRef>;
  listWeeks(category: string): Promise<{ publicId: string; weekStart: string; status: string; itemCount: number }[]>;
  listUnfixable(visible: Visible): Promise<{ orderPublicId: string; deliveryDate: string }[]>;
  dayServiceSummary: (today: string) => ReturnType<typeof dayServiceSummary>;
  getOptimoRouteStatus(): Promise<OptimoRouteStatus>;
  nextRoutePushStatus(today: string): Promise<RoutePushStatus | null>;
  getDriverLanes(date: string): Promise<DriverLane[]>;
  getKitchenWeek(visible: Visible, monday: string): Promise<KitchenWeekRow[]>;
  getKitchenWeekDishes(visible: Visible, monday: string): Promise<{ date: string; counts: KitchenCount[] }[]>;
};

type AnyDeps = OverviewDeps<never>;

export type OverviewPerms = { orders: boolean; delivery: boolean; payments: boolean; tickets: boolean; menus: boolean; editMenus: boolean };

const weekdayMd = (iso: string) => formatDateOnly(iso, { mode: "weekdayMd" });
const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

/** The headline figures. Revenue is read with the series but never leaves: the Overview shows none. */
async function glanceData(d: AnyDeps, visible: Visible, today: string, now: number, timeZone: string) {
  const s = await d.getOverviewSeries(visible, today, now);
  const days = s.days;
  return {
    tiffinsToday: days[13]!.tiffins,
    tiffinsLastWeek: days[6]!.tiffins,
    orders7: sum(days.slice(7).map((x) => x.orders)),
    ordersPrev7: sum(days.slice(0, 7).map((x) => x.orders)),
    ordersHref: ordersListHref({ dateQs: dateQs(rangeParams(zonedRangeMs(days[7]!.date, days[13]!.date, timeZone), timeZone, now, { exact: true })) }),
    activeHref: ordersListHref({}, { status: "active", clearDates: true, datesAll: true }),
    activePlans: s.activePlans,
    renewalRate: s.renewal.rate,
    renewalPrevRate: s.renewal.prevRate,
  };
}

export type ActionLine = {
  key: string;
  kind: "payment" | "route" | "menu" | "missed" | "renewal" | "ticket" | "meal-fill";
  count: number | null;
  label: string;
  sub: string;
  /** Show the label alone (a yes/no item, not a count). */
  bare?: boolean;
  verify?: { who: string; payment: TodayPayment };
  push?: { date: string; dayLabel: string; stops: number };
  link?: { href: string; text: string };
};

/** One line per area the viewer may act on; null when there is none. */
async function needsActionData(d: AnyDeps, visible: Visible, today: string, seesAll: boolean, perms: OverviewPerms, counts: () => Promise<TodayCounts> = () => d.getTodayCounts(visible, today)) {
  const [counted, [oldest]] = await Promise.all([
    perms.orders || perms.payments || perms.tickets ? counts() : null,
    perms.payments ? d.listReviewPayments(visible, 1) : Promise.resolve([]),
  ]);
  const lines: ActionLine[] = [];
  if (perms.payments) {
    // Quick action: verify the oldest payment in place (same rule as the queue's Verify); the rest via the pill filter.
    const canVerifyOldest = oldest != null && oldest.method !== "stripe" && inStatuses(PENDING, oldest.status);
    lines.push({
      key: "payment",
      kind: "payment",
      count: counted!.byKind.payment,
      label: "payments to verify",
      sub: oldest ? `oldest: ${oldest.customer}` : "oldest first",
      verify: canVerifyOldest
        ? { who: oldest.customer, payment: { orderId: oldest.orderId, paymentId: oldest.paymentId, amount: oldest.amount, method: oldest.method, reference: oldest.reference, proofUrl: oldest.proofUrl, status: oldest.status } }
        : undefined,
      link: { href: "/dashboard?type=payment#queue", text: "All" },
    });
  }
  if (seesAll) {
    const optimo = await d.getOptimoRouteStatus();
    const push = optimo.installed ? await d.nextRoutePushStatus(today).catch(() => null) : null;
    if (push) {
      const left = push.total - push.pushed;
      const canPush = left > 0 && optimo.hasApiKey;
      lines.push({
        key: "route",
        kind: "route",
        count: left,
        label: `stop${left === 1 ? "" : "s"} to push`,
        sub: `route ${weekdayMd(push.date)}`,
        push: canPush ? { date: push.date, dayLabel: weekdayMd(push.date), stops: push.total } : undefined,
        link: canPush ? undefined : { href: "/dashboard/dispatch", text: "Dispatch" },
      });
    }
  }
  // Next week's menu must be released before customers can pick.
  if (perms.menus) {
    const categories = (await d.foodCategoryRef()).filter((c) => c.active);
    const weeksByCategory = await Promise.all(categories.map((c) => d.listWeeks(c.key)));
    categories.forEach((c, i) => {
      const weeks = weeksByCategory[i]!;
      // Indian always shows; a category with no week yet (a coming-soon Health plan, a new one) stays quiet.
      if (c.key !== "tiffin" && weeks.length === 0) return;
      const nextStart = addDaysIso(weekStartFor(today, c.template), 7);
      const week = weeks.find((w) => w.weekStart === nextStart);
      const released = week?.status === "released";
      const name = c.key === "tiffin" ? "Next week's menu" : `Next ${c.name} menu`;
      lines.push({
        key: c.key === "tiffin" ? "menu" : `menu-${c.key}`,
        kind: "menu",
        count: released ? 0 : 1,
        label: `${name} ${released ? "released" : "not released"}`,
        bare: true,
        sub: `week of ${weekdayMd(nextStart)} · ${week ? week.status : "not started"}`,
        link: week
          ? { href: `/dashboard/menus/${week.publicId}`, text: "Open" }
          : perms.editMenus
            ? { href: c.key === "tiffin" ? "/dashboard/menus" : `/dashboard/menus?category=${encodeURIComponent(c.key)}`, text: "Create" }
            : undefined,
      });
    });
  }
  if (perms.orders) {
    // Meal deliveries past their cutoff that the fill job cannot complete. Shown only when there are some, so Indian-only staff see no new row.
    const unfixable = await d.listUnfixable(visible);
    const first = unfixable[0];
    if (first) lines.push({
      key: "meal-fill", kind: "meal-fill", count: unfixable.length,
      label: `meal deliver${unfixable.length === 1 ? "y needs" : "ies need"} dishes`,
      sub: `next: ${weekdayMd(first.deliveryDate)}`,
      link: { href: `/dashboard/orders/${first.orderPublicId}`, text: "Open" },
    });
    lines.push(
      { key: "missed", kind: "missed", count: counted!.byKind.missed, label: "missed days", sub: "past days nobody confirmed", link: { href: "/dashboard?type=missed#queue", text: "Review" } },
      { key: "renewal", kind: "renewal", count: counted!.byKind.renewal, label: "plans ending within 2 days", sub: "not renewed yet", link: { href: "/dashboard/renewals?ending=2", text: "Renew" } },
    );
  }
  if (perms.tickets) {
    lines.push({ key: "ticket", kind: "ticket", count: counted!.byKind.ticket, label: "tickets waiting", sub: counted!.overdueTickets ? `${counted!.overdueTickets} overdue` : "open and in progress", link: { href: "/dashboard/tickets", text: "Tickets" } });
  }
  return lines.length ? { lines } : null;
}

async function serviceData(d: AnyDeps, today: string) {
  const [{ rows, labelsByCategory }, settings, categories] = await Promise.all([d.dayServiceSummary(today), d.settings(), d.foodCategoryRef()]);
  const nameOf = new Map(categories.map((c) => [c.key, c.name]));
  const scheduled = rows.filter((r) => deliveryGroup(r) === "scheduled");
  const count = (g: string) => rows.filter((r) => deliveryGroup(r) === g).length;
  return {
    cutoffHour: settings.cutoffHour,
    total: rows.length,
    scheduled: scheduled.length,
    delivered: scheduled.filter((r) => r.status === "Delivered").length,
    onHold: count("skipped"),
    paused: count("paused"),
    cancelled: count("cancelled"),
    kitchen: [...labelsByCategory].map(([key, sizes]) => ({ key, name: nameOf.get(key) ?? key, sizes: [...sizes].sort((a, b) => b[1] - a[1]) })),
  };
}

async function menusData(d: AnyDeps, today: string, canEdit: boolean) {
  const weeks = await d.listWeeks("tiffin");
  const thisMonday = mondayOfIso(today);
  return {
    canEdit,
    rows: [
      { key: "this", title: "This week", monday: thisMonday },
      { key: "next", title: "Next week", monday: addDaysIso(thisMonday, 7) },
    ].map((r) => {
      const w = weeks.find((x) => x.weekStart === r.monday);
      return { ...r, week: w ? { publicId: w.publicId, status: w.status, itemCount: w.itemCount } : null };
    }),
  };
}

/** Next delivery day and how much of it is on OptimoRoute; null when OptimoRoute is not installed. */
async function routeData(d: AnyDeps, today: string) {
  const optimo = await d.getOptimoRouteStatus();
  if (!optimo.installed) return null;
  const status = await d.nextRoutePushStatus(today);
  const drivers = status ? (await d.getDriverLanes(status.date)).length : 0;
  return { status: status ? { date: status.date, pushed: status.pushed, total: status.total } : null, drivers, hasApiKey: optimo.hasApiKey };
}

async function kitchenData(d: AnyDeps, visible: Visible, monday: string, thisMonday: string, today: string, seesAll: boolean) {
  const [plans, dishes] = await Promise.all([d.getKitchenWeek(visible, monday), seesAll ? d.getKitchenWeekDishes(visible, monday) : Promise.resolve(null)]);
  const dates = Array.from({ length: 7 }, (_, i) => addDaysIso(monday, i));
  // Open on today when it is in this week and has something to cook, else the first day that does.
  const cooking = dishes?.filter((d) => d.counts.length > 0).map((d) => d.date) ?? [];
  return { plans, dishes, dates, defaultDay: cooking.includes(today) ? today : (cooking[0] ?? dates[0]!), monday, thisMonday, today };
}

async function queueData(d: AnyDeps, visible: Visible, now: number, activeType: TodayKind | null, kinds: readonly TodayKind[], counts: () => Promise<TodayCounts>) {
  const [totals, queue] = await Promise.all([counts(), d.getTodayQueue(visible, now, activeType ? [activeType] : kinds)]);
  // Pills are quick filters: each carries the exact total; picking one filters on the server before the 50 cap.
  return { rows: queue.items, failed: queue.failed, pills: kinds.map((k) => ({ kind: k, count: totals.byKind[k] })), activeType, now };
}


/**
 * The caller gates the session. Every section needs its own domain's read permission and streams on its own; a section
 * left out runs no query.
 */
async function overviewPageData<S extends { user: { email: string } }>(d: OverviewDeps<S>, session: S, search: { type?: string; week?: string }) {
  const [visible, seesMenus, editMenus, seesOrders, seesDelivery, seesPayments, seesTickets, { timezone }, firstName] = await Promise.all([
    d.visibleOrgs(session),
    d.can({ menu: ["read"] }),
    d.can({ menu: ["write"] }),
    d.can({ order: ["read"] }),
    d.can({ delivery: ["read"] }),
    d.can({ finance: ["verify"] }),
    d.can({ ticket: ["read"] }),
    d.settings(),
    d.staffFirstName(session.user.email),
  ]);
  const now = requestNow();
  const today = zonedDateIso(now, timezone);
  // "Hi Vishwas" and "Saturday, October 31", both from the app timezone's today.
  const title = firstName ? `Hi ${firstName}` : "Overview";
  const todayLabel = formatDateOnly(today, { mode: "fullDate" });
  const waiting = `${todayLabel} · What is waiting on us today.`;
  if (noVisibleOrgs(visible)) return { state: "no-client" as const, title, subtitle: waiting };
  if (!seesMenus && !seesOrders && !seesDelivery && !seesPayments && !seesTickets) return { state: "empty" as const, title, subtitle: todayLabel };

  const perms: OverviewPerms = { orders: seesOrders, delivery: seesDelivery, payments: seesPayments, tickets: seesTickets, menus: seesMenus, editMenus };
  const kinds = OVERVIEW_KINDS.filter((k) => (k === "payment" ? seesPayments : k === "ticket" ? seesTickets : seesOrders));
  const activeType = isTodayKind(search.type) && kinds.includes(search.type) ? search.type : null;
  const seesAll = seesDelivery && (await d.coversAllOrgs(visible));
  const thisMonday = mondayOfIso(today);
  const counts = once(() => d.getTodayCounts(visible, today));
  return {
    state: "ok" as const,
    title,
    subtitle: waiting,
    sections: {
      glance: seesOrders ? glanceData(d, visible, today, now, timezone) : undefined,
      action: needsActionData(d, visible, today, seesAll, perms, counts),
      service: seesAll ? serviceData(d, today) : undefined,
      menus: seesMenus ? menusData(d, today, editMenus) : undefined,
      queue: kinds.length ? queueData(d, visible, now, activeType, kinds, counts) : undefined,
      route: seesAll ? routeData(d, today) : undefined,
      lanes: seesAll ? d.getDriverLanes(today) : undefined,
      kitchen: seesOrders ? kitchenData(d, visible, parseWeekParam(search.week) ?? thisMonday, thisMonday, today, seesAll) : undefined,
    },
  };
}

/** The Overview's sections and page over whichever store `deps` read. */
export const overviewWith = <S extends { user: { email: string } }>(d: OverviewDeps<S>) => ({
  glanceData: (visible: Visible, today: string, now: number, timeZone: string) => glanceData(d as AnyDeps, visible, today, now, timeZone),
  needsActionData: (visible: Visible, today: string, seesAll: boolean, perms: OverviewPerms, counts?: () => Promise<TodayCounts>) => needsActionData(d as AnyDeps, visible, today, seesAll, perms, counts),
  serviceData: (today: string) => serviceData(d as AnyDeps, today),
  menusData: (today: string, canEdit: boolean) => menusData(d as AnyDeps, today, canEdit),
  routeData: (today: string) => routeData(d as AnyDeps, today),
  kitchenData: (visible: Visible, monday: string, thisMonday: string, today: string, seesAll: boolean) => kitchenData(d as AnyDeps, visible, monday, thisMonday, today, seesAll),
  overviewPageData: (session: S, search: { type?: string; week?: string }) => overviewPageData(d, session, search),
});

export type OverviewData = ReturnType<typeof overviewWith<{ user: { email: string } }>>;
