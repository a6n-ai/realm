import { zonedDateIso } from "@foundry/commons";
import { addDaysIso } from "@foundry/commons/util/dates";
import { findMethod } from "@foundry/payments";
import { eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { PlanType } from "@/db/schema/enums";
import { categoryPortionSlotsForMealSize, categoryPortionsForMealSize } from "@/lib/catalog/category-portions";
import { dropOffCatalog } from "@/lib/catalog/drop-off";
import { loadCatalogSnapshotCachedD1 } from "@/lib/catalog/load.d1";
import { toClientCatalog } from "@/lib/catalog/types";
import { dropOffsFor } from "@/lib/deliveries/address-drop-off.service.d1";
import { d1CalendarDeps } from "@/lib/deliveries/calendar/deps.d1";
import {
  makeupSourceIdsForOrder,
  myActiveSubscriptions,
  myAgendaDots,
  myCalendar,
  myDeliveries,
  myEndedPlan,
  myPausePanel,
  mySubscriptionWindows,
  myTiffinCounts,
  myWaitlistedSubscriptions,
} from "@/lib/deliveries/customer-deliveries.service.d1";
import { holidayNamesForUser } from "@/lib/deliveries/holidays.service.d1";
import { forFoodCategory, swapCategoriesForMealSize } from "@/lib/menu/dish-categories.d1";
import { portionsAfterSwaps } from "@/lib/menu/eating-day-portions.d1";
import { orderPaymentLocked } from "@/lib/orders/access.d1";
import { customerStartChange, type OrdersOutside } from "@/lib/orders/orders.service.d1";
import { getClaimPaymentContextForOrder } from "@/lib/payments/claim.d1";
import { getPaymentConfig } from "@/lib/payments/payment-config.d1";
import { createAddressServiceD1 } from "@/lib/services/addresses.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { planWhatsApp } from "@/lib/whatsapp-service/customer.d1";
import { buildPlanContext, dropOffCategory, toCalendarInputs, type PlanView } from "./adapter";
import { buildTrips } from "./index";
import { publicDay, publicSubscription } from "./public-day";
import { defaultWeek, ISO, parseWeekParam, splitAgenda, weekStartOn } from "./week";

export type CustomerDeliveriesQuery = { week?: string; sub?: string; trip?: string; action?: string };

/** What the Postgres service read from the request or called outside the database. */
export type CustomerPlanOutside = {
  orders: OrdersOutside;
  /** The customer's client, as `resolveRequestOrg` gave it. */
  orgId: string | null;
  /** Whether a Stripe runtime is configured; the card option hides when it is not. */
  stripeRuntimeUp(): Promise<boolean>;
  now?: number;
};

// PlanView and the view types still carry the Postgres service types (bigint ids); nothing in the view reads an id as a number.
type PgSub = Parameters<typeof publicSubscription>[0];
type PgDays = PlanView["days"];

/** Everything the customer deliveries page shows: the no-plan state, or one plan's view with its trips. */
/** `knownName`: the caller's name when it already has the session; omitted, it is read from users. */
export async function loadCustomerDeliveriesD1(
  db: Db,
  out: CustomerPlanOutside,
  userId: string,
  query: CustomerDeliveriesQuery,
  knownName?: string | null,
  mode?: PlanType,
) {
  const { week: weekParam, sub: subParam, trip: tripParam, action: actionParam } = query;
  const now = out.now ?? Date.now();
  const settings = await getAppSettingsD1(db, now);
  const { timezone, cutoffHour, currency } = settings;
  const today = zonedDateIso(now, timezone);
  const deps = d1CalendarDeps(db);
  const stripeAvailable = async () => findMethod(await getPaymentConfig(db), "stripe")?.enabled === true && (await out.stripeRuntimeUp());

  const [activeSubs, waitlisted, windows, customerName] = await Promise.all([
    myActiveSubscriptions(db, userId, now, deps),
    myWaitlistedSubscriptions(db, userId, now),
    mySubscriptionWindows(db, userId, today),
    knownName !== undefined
      ? knownName
      : db.select({ name: s.users.name }).from(s.users).where(eq(s.users.id, userId)).limit(1).then(([r]) => r?.name ?? null),
  ]);
  // The plan switcher, page and agenda show the mode's template only; the other template's plans are one header switch away.
  const allSubs = mode ? activeSubs.filter((x) => x.planType === mode) : activeSubs;
  if (allSubs.length === 0) {
    const cardOk = waitlisted.some((x) => x.pay && !x.pay.expired) ? await stripeAvailable() : true;
    return { kind: "none" as const, waitlisted, ended: waitlisted.length ? null : await myEndedPlan(db, userId), cardAvailable: cardOk };
  }
  const subs = allSubs.toSorted((a, b) => (windows[a.publicId]?.first ?? "").localeCompare(windows[b.publicId]?.first ?? "") || a.publicId.localeCompare(b.publicId));

  // The page shows ONE plan; ?sub picks it, else the plan with the soonest upcoming delivery.
  const soonest = [...subs].filter((x) => windows[x.publicId]?.next).sort((a, b) => windows[a.publicId]!.next!.localeCompare(windows[b.publicId]!.next!))[0];
  const sub = subs.find((x) => x.publicId === subParam) ?? soonest ?? subs[0]!;
  const win = windows[sub.publicId];

  // One light query for the strip; the heavy per-trip calendar is loaded for the selected week only.
  // The strip starts at this plan's first week (a plan starting next month must not open with empty weeks to scroll past).
  const sunday = sub.sundayWeek === true;
  const firstWeek = weekStartOn(win && win.first > today ? win.first : today, sunday);
  const lastWeek = weekStartOn(win && win.last > today ? win.last : today, sunday);
  const all = await myAgendaDots(db, userId, firstWeek, addDaysIso(lastWeek, 13));
  const { agenda, otherPlanDays } = splitAgenda(all, sub.publicId, win?.first, sub.foodCategory);

  const tripWeek = tripParam && ISO.test(tripParam) ? weekStartOn(tripParam, sunday) : null;
  const requested = parseWeekParam(weekParam, sunday) ?? tripWeek ?? defaultWeek(today, win?.first, sunday);
  const weekStart = requested < firstWeek ? firstWeek : requested > lastWeek ? lastWeek : requested;
  const from = addDaysIso(weekStart, -3);
  const until = addDaysIso(weekStart, 6);
  const addresses = createAddressServiceD1(db, { zoneFor: async () => null, now: () => now });

  const [locked, rows, catalog, calendar, counts, pause, makeupSources, categoryRows, swapCategories, holidays, startChange, savedAddresses, whatsapp] = await Promise.all([
    orderPaymentLocked(db, sub.publicId),
    myDeliveries(db, userId, from, until),
    loadCatalogSnapshotCachedD1(db, settings, out.orgId, now),
    myCalendar(db, userId, sub.publicId, { from, until }, now, deps),
    myTiffinCounts(db, userId, sub.publicId),
    myPausePanel(db, userId, sub.publicId),
    makeupSourceIdsForOrder(db, sub.publicId),
    forFoodCategory(db, sub.foodCategory),
    swapCategoriesForMealSize(db, sub.mealSizeId),
    holidayNamesForUser(db, userId, today),
    customerStartChange(db, { ...out.orders, now }, userId, sub.publicId),
    addresses.list({ userId, orgId: out.orgId }),
    planWhatsApp(db, sub.planType),
  ]);
  const days = calendar.map(publicDay as never) as unknown as PgDays;
  // Payment-review plans hide the calendar and show the claim form instead.
  const claimPayment = locked
    ? await getClaimPaymentContextForOrder(db, { kind: "customer", userId }, sub.publicId, await getPaymentConfig(db))
    : null;
  const cardAvailable = claimPayment?.methodId === "stripe" ? await stripeAvailable() : false;
  const categoryLabels = Object.fromEntries(categoryRows.map((r) => [r.key, r.label]));
  const ctx = buildPlanContext({ counts, cutoffHour, timezone, limits: settings, startDate: win?.first, holidays, otherPlanDays });
  const [portionsByDate, addressDropOffs] = await Promise.all([
    portionsAfterSwaps(db, sub.publicId, days as never),
    dropOffsFor(db, savedAddresses.map((a) => a.publicId)),
  ]);
  const mealSizeId = sub.mealSizeId as unknown as bigint;
  const plan: PlanView = {
    orderId: sub.publicId,
    sub: publicSubscription(sub as unknown as PgSub),
    counts,
    ctx,
    pause,
    startChange,
    today,
    days,
    categoryLabels,
    categoryPortions: categoryPortionsForMealSize(catalog.mealSizes, mealSizeId),
    categoryPortionSlots: categoryPortionSlotsForMealSize(catalog.mealSizes, mealSizeId, sub.addons),
    portionsByDate,
    swapCategories: Object.fromEntries(swapCategories),
    savedAddresses,
    addressDropOffs,
    dropOff: dropOffCatalog(toClientCatalog(catalog).deliveryCharges, catalog.waivers, dropOffCategory(sub as never)),
  };
  const inputs = toCalendarInputs({
    days,
    rows: rows.filter((r) => r.orderPublicId === sub.publicId) as unknown as Parameters<typeof toCalendarInputs>[0]["rows"],
    makeupSources,
    categoryLabels,
    swapCategories: Object.fromEntries(swapCategories),
  });
  const trips = buildTrips(inputs, now, ctx, sub.publicId);
  const initialTrip = tripParam && trips.some((t) => t.date === tripParam || t.coversDates.includes(tripParam)) ? tripParam : null;

  return {
    kind: "plan" as const,
    plan,
    subs: subs.map((x) => publicSubscription(x as unknown as PgSub)),
    waitingRenewal: waitlisted.length > 0,
    windows,
    trips,
    agenda,
    weekStart,
    firstWeek,
    lastWeek,
    now,
    customerName,
    locked,
    claimPayment,
    cardAvailable,
    currency,
    initialTrip,
    initialAction: actionParam ?? null,
    whatsapp,
  };
}
