import { NotFoundError, weekdayKey } from "@foundry/commons";
import { createLogger } from "@foundry/commons/logger";
import { isoToUtcDate } from "@foundry/commons/util/dates";
import type { FileDetail } from "@foundry/storage/model";
import { and, asc, desc, eq, gte, inArray, isNotNull, lte, notInArray, or, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { Ordering, PlanType } from "@/db/schema/enums";
import type { DropOffValue } from "@/lib/catalog/drop-off";
import { TEMPLATES, weeksCap } from "@/lib/catalog/templates";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { cutoffPassedSql } from "@/lib/dates/cutoff-sql.d1";
import { appTodayIso } from "@/lib/dates/today";
import { toDropOffValues } from "@/lib/deliveries/address-drop-off.service.d1";
import type { CalendarDeps } from "@/lib/deliveries/calendar/deps";
import { d1CalendarDeps } from "@/lib/deliveries/calendar/deps.d1";
import { loadExtraDates } from "@/lib/deliveries/delivery-extras.d1";
import { autoResumeIfElapsed, lapseElapsedPausesSafe } from "@/lib/deliveries/pause-days.service.d1";
import { getPauseLimitsForDisplay, getPauseUsage } from "@/lib/deliveries/pause-limits.service.d1";
import { CUSTOMER_PAUSED, isLapsedPause, isOrderFullyPaused, lapsedPauseDates } from "@/lib/deliveries/pause-state.d1";
import { handedOnIds } from "@/lib/deliveries/row-state.d1";
import { liveDeliveryDates } from "@/lib/deliveries/row-state.pure";
import { coveredDates, formatCoversLabel, swapAppliesTo } from "@/lib/deliveries/schedule/coverage";
import { planDeliveryDays, type DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { deliveredTiffinCount, scheduledTiffinCount, type DeliveryForCounts } from "@/lib/deliveries/tiffin-counts";
import { chunks } from "@/lib/menu/batch.d1";
import { forFoodCategory, swapPairsForMealSize } from "@/lib/menu/dish-categories.d1";
import { allowedDishIdsForMealSize } from "@/lib/menu/dish-eligibility.d1";
import { dishNames, readMealCounts, type MealState } from "@/lib/menu/meal-picks.service.d1";
import { mealSizeFacts } from "@/lib/menu/meal-size-facts.d1";
import { getReleasedWeeks } from "@/lib/menu/menu.d1";
import { loadSubscriptionAddons, type SubscriptionAddon } from "@/lib/menu/order-addon-items.d1";
import {
  createMealResolveCache,
  resolveDeliveryMealsForWeek,
  resolvedMealsWeekKey,
  type ResolvedCategory,
} from "@/lib/menu/resolve-delivery-meal.d1";
import type { ExchangeOverride } from "@/lib/menu/swap-rules";
import { resolveTripDay, weekLoader } from "@/lib/menu/trip-meals.d1";
import { weekStartFor } from "@/lib/menu/week";
import { assertOwnsOrder, orderRefByPublicId } from "@/lib/orders/access.d1";
import { earliestNewPlanStart, lastRunningTiffinDate } from "@/lib/orders/order-window.d1";
import { isHiddenFromCustomer, orderDisplayStatus } from "@/lib/orders/display-status";
import { isQuantityOrder, weeklyUnitsOf } from "@/lib/orders/ordering";
import { ENDED, RUNNING, UNSTARTED } from "@/lib/orders/status";
import { orderStatusIn } from "@/lib/orders/status-sql.d1";
import { isWordpressImport } from "@/lib/orders/wordpress-import";
import { orderPaymentStatuses } from "@/lib/payments/order-payments.d1";
import { planPaymentSql } from "@/lib/payments/status-sql.d1";
import { isWeeklyOption } from "@/lib/schedule/weekly";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";

const log = createLogger("customer-deliveries");

type Delivery = typeof s.deliveries.$inferSelect;
export type CustomerDelivery = Delivery & {
  /** Name of the holiday that closed this row; null otherwise. */
  holidayName?: string | null;
  orderPublicId: string;
  planName: string;
  isMakeup: boolean;
  dropOff?: DropOffValue;
  /** A held day that was paused and never put back: it has no route stop, so Move is open at once. */
  lapsedPause?: boolean;
  /** A route_pushed activity exists: the stop reached OptimoRoute. */
  routePushed?: boolean;
};

export type Subscription = {
  ordering: Ordering;
  /** Meals per delivery, Monday-first; null on a day order. */
  unitsPerDelivery: number[] | null;
  /** Meals a week on a meal plan; 0 on a day order. */
  weeklyUnits: number;
  publicId: string;
  planName: string;
  planType: "tiffin" | "healthy";
  foodCategory: string;
  planKey: string;
  status: string;
  /** Shared tag vocabulary: Active / Payment review / Completed (Rejected never reaches /me). */
  displayStatus: string;
  fullName: string;
  addressLine: string;
  city: string;
  postalCode: string;
  zoneId: string | null;
  mealSizeId: string;
  mealSizeName: string;
  /** A per-customer custom meal: its name is the composition ("1 Rice + 8 Roti + …"). */
  mealSizeCustom?: boolean;
  /** A trial order: dishes can be edited, and the plan cannot be paused or moved. */
  trial?: boolean;
  /** Add-ons on the order, each riding in every tiffin. */
  addons?: SubscriptionAddon[];
  persons: number;
  /** Per-category item counts stored on the order (e.g. sabzi: 2). */
  categoryCounts: Record<string, number>;
  /** Admin-set plan tag (same colour as dish plan chips). */
  tagLabel?: string | null;
  tagColor?: string | null;
  frequencyKey?: string;
  /** A Sunday option's week runs Sun-Sat: the delivery timeline starts its columns on Sunday. */
  sundayWeek?: boolean;
  /** The plan's place type and strategies, as still offered. */
  dropOff?: DropOffValue;
  /** Computed on read: paused days remain and nothing is scheduled today or later. orders.status stays active. */
  fullyPaused?: boolean;
};

const VISIBLE = ["scheduled", "paused", "skipped"] as const;

export async function myActiveSubscriptions(
  db: Db,
  userId: string,
  now = Date.now(),
  deps: CalendarDeps = d1CalendarDeps(db),
): Promise<Subscription[]> {
  // A paused day past its cutoff did not go out: make it a hold before anything reads it, so the
  // timeline and Move see the same row. Each conversion takes the order's lock and runs once.
  const stranded = await db
    .selectDistinct({ id: s.orders.id })
    .from(s.orders)
    .innerJoin(s.deliveries, eq(s.deliveries.orderId, s.orders.id))
    .where(and(eq(s.orders.userId, userId), CUSTOMER_PAUSED, cutoffPassedSql(now)));
  await Promise.all(stranded.map((o) => lapseElapsedPausesSafe(db, o.id, deps, now)));
  // Legacy range pauses: close an elapsed window and return an order that has nothing paused left to active.
  const pausedOrderIds = await db
    .select({ id: s.orders.id })
    .from(s.orders)
    .where(and(eq(s.orders.userId, userId), eq(s.orders.status, "paused")));
  await Promise.all(pausedOrderIds.map((o) => autoResumeIfElapsed(db, o.id, deps, now)));

  const rows = await db
    .select({
      id: s.orders.id,
      publicId: s.orders.id,
      planName: s.plans.name,
      planType: s.plans.planType,
      foodCategory: s.plans.foodCategory,
      planKey: s.plans.key,
      ordering: s.orders.ordering,
      unitsPerDelivery: s.orders.unitsPerDelivery,
      status: s.orders.status,
      fullName: s.orders.fullName,
      addressLine: s.orders.addressLine,
      city: s.orders.city,
      postalCode: s.orders.postalCode,
      zoneId: s.orders.zoneId,
      mealSizeId: s.orders.mealSizeId,
      mealSizeName: s.mealSizes.name,
      mealSizeCustom: s.mealSizes.custom,
      trialLength: s.orders.trialLength,
      persons: s.orders.persons,
      categoryCounts: s.orders.categoryCounts,
      tagLabel: s.plans.tagLabel,
      tagColor: s.plans.tagColor,
      frequencyKey: s.deliveryFrequencies.key,
      frequencyWeekdays: s.deliveryFrequencies.weekdays,
      deliveryStrategyIds: s.orders.deliveryStrategyIds,
      deliveryTagId: s.orders.deliveryTagId,
    })
    .from(s.orders)
    .innerJoin(s.plans, eq(s.orders.planId, s.plans.id))
    .innerJoin(s.mealSizes, eq(s.orders.mealSizeId, s.mealSizes.id))
    .innerJoin(s.deliveryFrequencies, eq(s.orders.frequencyId, s.deliveryFrequencies.id))
    .where(and(eq(s.orders.userId, userId), orderStatusIn(RUNNING)));
  const dropOffs = await toDropOffValues(db, rows.map((r) => ({ tagId: r.deliveryTagId, strategyIds: r.deliveryStrategyIds })));

  const payByOrder = await orderPaymentStatuses(db, rows.map((r) => r.id));
  const addonsByOrder = await loadSubscriptionAddons(db, rows.map((r) => r.id));
  const { timezone } = await getAppSettingsD1(db, now);
  const today = appTodayIso(timezone, now);
  const fullyPaused = new Set<string>();
  for (const r of rows) if (r.status === "active" && (await isOrderFullyPaused(db, r.id, today, now))) fullyPaused.add(r.id);
  return rows
    .map((r, i) => ({ r, dropOff: dropOffs[i] }))
    .filter(({ r }) => !isHiddenFromCustomer(payByOrder.get(r.id) ?? []))
    .map(({ r, dropOff }) => {
      const paymentStatuses = payByOrder.get(r.id) ?? [];
      return {
        publicId: r.publicId,
        planName: r.planName,
        planType: r.planType,
        foodCategory: r.foodCategory,
        planKey: r.planKey,
        ordering: r.ordering,
        unitsPerDelivery: r.unitsPerDelivery,
        weeklyUnits: weeklyUnitsOf(r.unitsPerDelivery),
        status: r.status,
        displayStatus: orderDisplayStatus(r.status, paymentStatuses),
        fullName: r.fullName,
        addressLine: r.addressLine,
        city: r.city,
        postalCode: r.postalCode,
        zoneId: r.zoneId,
        mealSizeId: r.mealSizeId,
        mealSizeName: r.mealSizeName,
        mealSizeCustom: r.mealSizeCustom,
        trial: r.trialLength != null,
        addons: addonsByOrder.get(r.id) ?? [],
        persons: r.persons,
        categoryCounts: (r.categoryCounts as Record<string, number> | null) ?? {},
        tagLabel: r.tagLabel,
        tagColor: r.tagColor,
        frequencyKey: r.frequencyKey,
        sundayWeek: isQuantityOrder(r)
          ? TEMPLATES[r.planType].weekStartDay === "sun"
          : isWeeklyOption({ weekdays: r.frequencyWeekdays }) && r.frequencyWeekdays?.[0] === "sun",
        dropOff,
        fullyPaused: fullyPaused.has(r.id),
      };
    });
}

/**
 * The customer's own order ids, as a subquery. Filtering deliveries by it, not by `orders.user_id = ?` after the join, makes the
 * planner start from the customer's orders and read only their deliveries through the (order_id, delivery_date) unique index.
 * With the join filter alone it walks every customer's deliveries for the status and dates through deliveries_status_date_idx
 * (about 34k rows a call on production) and drops the rest afterwards.
 */
const ownOrderIds = (db: Db, userId: string) => db.select({ id: s.orders.id }).from(s.orders).where(eq(s.orders.userId, userId));

/** First, last and next (>= today) delivery date of each of the customer's plans, keyed by order publicId. */
export type SubscriptionWindow = { first: string; last: string; next: string | null };

export async function mySubscriptionWindows(db: Db, userId: string, today: string): Promise<Record<string, SubscriptionWindow>> {
  const rows = await db
    .select({
      publicId: s.orders.id,
      first: sql<string>`min(${s.deliveries.deliveryDate})`,
      last: sql<string>`max(${s.deliveries.deliveryDate})`,
      next: sql<string | null>`min(case when ${s.deliveries.deliveryDate} >= ${today} then ${s.deliveries.deliveryDate} end)`,
    })
    .from(s.deliveries)
    .innerJoin(s.orders, eq(s.deliveries.orderId, s.orders.id))
    .where(and(inArray(s.deliveries.orderId, ownOrderIds(db, userId)), inArray(s.deliveries.status, [...VISIBLE])))
    .groupBy(s.orders.id);
  return Object.fromEntries(rows.map((r) => [r.publicId, { first: String(r.first), last: String(r.last), next: r.next == null ? null : String(r.next) }]));
}

/** One entry per (plan, EATING day). `truck` marks the eating day the delivery arrives on. */
export type AgendaDay = {
  /** Name of the holiday that closed this day. */
  holiday?: string | null;
  orderId: string;
  foodCategory: string;
  status: "scheduled" | "paused" | "skipped" | "cancelled";
  cutoffAt: number;
  deliveryDate: string;
  truck: boolean;
  /** Only on the truck day: tiffins and eating days the trip feeds. */
  units: number;
  covers: string[];
  /** This date used to be its own trip, now merged into this one — render as "moved", not the trip's live status. */
  moved?: boolean;
  optimoCompletionStatus?: string | null;
  /** The delivery row's public id (what OptimoRoute knows the stop as). */
  deliveryId?: string;
  /** A hold that began as a pause and never had a route stop: still drawn as Paused. */
  lapsedPause?: boolean;
};

/** The holiday name of a row, only while the row is closed: a scheduled row is going out whatever tag it kept. Every read uses this one expression. */
const closedHolidayName = sql<string | null>`case when ${s.deliveries.status} <> 'scheduled' then ${s.holidays.name} end`;

/**
 * Light agenda for the week strip: one query, no meals/menus. Keyed by EATING day (a trip fans out to each
 * covered day); merged-source rows are skipped because their day already sits in the target trip's covers.
 */
export async function myAgendaDots(db: Db, userId: string, from: string, until: string): Promise<Record<string, AgendaDay[]>> {
  const rows = await db
    .select({ d: s.deliveries, orderId: s.orders.id, foodCategory: s.plans.foodCategory, holidayName: closedHolidayName })
    .from(s.deliveries)
    .innerJoin(s.orders, eq(s.deliveries.orderId, s.orders.id))
    .innerJoin(s.plans, eq(s.orders.planId, s.plans.id))
    .leftJoin(s.holidays, eq(s.holidays.id, s.deliveries.holidayId))
    .where(and(inArray(s.deliveries.orderId, ownOrderIds(db, userId)), inArray(s.deliveries.status, [...VISIBLE]), gte(s.deliveries.deliveryDate, from), lte(s.deliveries.deliveryDate, until)))
    .orderBy(asc(s.deliveries.deliveryDate));
  const out: Record<string, AgendaDay[]> = {};
  const lapsed = await lapsedPauseDates(db, [...new Set(rows.filter((r) => r.d.status === "skipped").map((r) => r.d.orderId))]);
  // A whole-trip reschedule leaves the old row skipped and inserts a makeup.
  // The old day is no longer a delivery, so it must not keep a status dot.
  const replacedByMakeup = handedOnIds(rows.map(({ d }) => d));
  // A merged source's OWN date is now moved: mark it on the target's dot instead of showing the target's live status there.
  const movedDatesByTarget = new Map<string, Set<string>>();
  for (const { d } of rows) {
    if (d.mergedIntoDeliveryId == null) continue;
    const key = d.mergedIntoDeliveryId;
    const set = movedDatesByTarget.get(key) ?? movedDatesByTarget.set(key, new Set()).get(key)!;
    for (const date of coveredDates(d)) set.add(date);
  }
  for (const { d, orderId, foodCategory, holidayName } of rows) {
    // A day a holiday closed keeps its own dot whatever happened to its tiffins (paused with added
    // days, or held and moved after the fact). No truck: nothing arrives that day.
    if (holidayName) {
      for (const date of new Set([d.deliveryDate, ...coveredDates(d)])) {
        (out[date] ??= []).push({ orderId, foodCategory, status: d.status as AgendaDay["status"], cutoffAt: Number(d.cutoffAt), deliveryDate: d.deliveryDate, truck: false, units: 0, covers: coveredDates(d), optimoCompletionStatus: null, deliveryId: d.id, holiday: holidayName });
      }
      continue;
    }
    if (d.mergedIntoDeliveryId != null || replacedByMakeup.has(d.id)) continue;
    const covers = coveredDates(d);
    const moved = movedDatesByTarget.get(d.id);
    for (const date of covers) {
      (out[date] ??= []).push({ orderId, foodCategory, status: d.status as AgendaDay["status"], cutoffAt: Number(d.cutoffAt), deliveryDate: d.deliveryDate, truck: date === d.deliveryDate, units: d.tiffinUnits, covers, moved: moved?.has(date), optimoCompletionStatus: d.optimoCompletionStatus, deliveryId: d.id, lapsedPause: isLapsedPause(d, lapsed.get(d.orderId)) });
    }
    // A doubled day (moved tiffin landed on an eating day) keeps ONE dot: both tiffins share the trip's
    // status, and a second "Moved" dot read as if the day moved away. The day panel's "In from" pill says where it came from.
    // The eat dates stayed put and the truck moved: mark the arrival day, or that Friday looks empty.
    if (d.status === "scheduled" && !covers.includes(d.deliveryDate)) {
      (out[d.deliveryDate] ??= []).push({ orderId, foodCategory, status: "scheduled", cutoffAt: Number(d.cutoffAt), deliveryDate: d.deliveryDate, truck: true, units: d.tiffinUnits, covers, optimoCompletionStatus: d.optimoCompletionStatus, deliveryId: d.id });
    }
  }
  // A moved tiffin eats on its new day now; its old day keeps a "moved" dot unless another tiffin still eats there.
  const byId = new Map(rows.map((r) => [r.d.id, r]));
  const moves = rows.length === 0
    ? []
    : (await Promise.all(
        chunks(rows.map((r) => r.d.id)).map((c) =>
          db
            .select({ fromId: s.deliveryMoves.fromDeliveryId, toId: s.deliveryMoves.toDeliveryId, from: s.deliveryMoves.fromEatDate })
            .from(s.deliveryMoves)
            .where(inArray(s.deliveryMoves.fromDeliveryId, c)),
        ),
      )).flat();
  for (const m of moves) {
    const src = byId.get(m.fromId!)!;
    if (!m.from || m.from < from || m.from > until) continue;
    const mine = out[m.from]?.filter((x) => x.orderId === src.orderId) ?? [];
    // The truck still came that day, but nothing is eaten there any more: the day reads Moved.
    if (mine.length && mine.every((x) => x.truck && !x.covers.includes(m.from!))) { for (const x of mine) x.moved = true; continue; }
    if (mine.length) continue;
    const t = byId.get(m.toId)?.d ?? src.d;
    out[m.from] = [{ orderId: src.orderId, foodCategory: src.foodCategory, status: t.status as AgendaDay["status"], cutoffAt: Number(t.cutoffAt), deliveryDate: t.deliveryDate, truck: false, units: t.tiffinUnits, covers: coveredDates(t), moved: true, optimoCompletionStatus: t.optimoCompletionStatus, deliveryId: t.id }];
  }
  return out;
}

// Scoped to orders.userId. Cancelled rows are filtered by delivery status: cancelling an order marks
// every affected delivery cancelled. `menu` names the menu the days are shown on: a weekly section (Bowls) has a menu of its own,
// so its deliveries stay off every other one.
export async function myDeliveries(db: Db, userId: string, from: string, until: string, planType?: PlanType, menu?: string): Promise<CustomerDelivery[]> {
  const rows = await db
    .select({
      d: s.deliveries,
      orderPublicId: s.orders.id,
      planName: s.plans.name,
      holidayName: closedHolidayName,
      // Pinned to the delivery index: left to itself the planner walks every route_pushed row (about 17k) once per query.
      routePushed: sql<number>`exists (select 1 from ${s.orderActivities} indexed by order_activities_delivery_idx where ${s.orderActivities.deliveryId} = ${s.deliveries.id} and ${s.orderActivities.type} = 'route_pushed')`,
    })
    .from(s.deliveries)
    .innerJoin(s.orders, eq(s.deliveries.orderId, s.orders.id))
    .innerJoin(s.plans, eq(s.orders.planId, s.plans.id))
    .leftJoin(s.holidays, eq(s.holidays.id, s.deliveries.holidayId))
    .where(
      and(
        inArray(s.deliveries.orderId, ownOrderIds(db, userId)),
        planType ? eq(s.plans.planType, planType) : undefined,
        menu ? or(eq(s.plans.foodCategory, menu), notInArray(s.plans.foodCategory, db.select({ key: s.foodCategories.key }).from(s.foodCategories).where(isNotNull(s.foodCategories.mealStyle)))) : undefined,
        inArray(s.deliveries.status, [...VISIBLE]),
        gte(s.deliveries.deliveryDate, from),
        lte(s.deliveries.deliveryDate, until),
      ),
    )
    .orderBy(asc(s.deliveries.deliveryDate));
  const dropOffs = await toDropOffValues(db, rows.map((r) => ({ tagId: r.d.deliveryTagId, strategyIds: r.d.deliveryStrategyIds })));
  const held = [...new Set(rows.filter((r) => r.d.status === "skipped").map((r) => r.d.orderId))];
  const lapsed = await lapsedPauseDates(db, held);
  return rows.map((r, i) => ({
    ...r.d,
    publicId: r.d.id,
    orderPublicId: r.orderPublicId,
    planName: r.planName,
    holidayName: r.holidayName,
    isMakeup: r.d.makeupForDeliveryId !== null,
    // The delivery's own drop-off; only meaningful when re-addressed (then no tag = none).
    dropOff: dropOffs[i],
    lapsedPause: isLapsedPause(r.d, lapsed.get(r.d.orderId)),
    routePushed: Boolean(r.routePushed),
  }));
}

export type TiffinCounts = {
  /** tiffinCount snapshot from checkout (persons × delivery days) plus complimentary tiffins. */
  total: number;
  /** Free tiffins staff gave, included in total. */
  complimentary: number;
  /** Days past cutoff that stayed scheduled (incl. make-ups), × persons. */
  delivered: number;
  /** total − delivered: future scheduled days and tiffins not yet delivered (failed, not moved). */
  remaining: number;
  /** Part of remaining on a dated trip (upcoming or awaiting confirmation). */
  scheduled: number;
  /** remaining − scheduled: on hold / missed tiffins that still need a date. */
  unscheduled: number;
  /** Tiffins per delivery day = persons. */
  persons: number;
  /** Latest delivery_date on any row. */
  lastDeliveryDate: string | null;
  /** The delivery date before the last one: the move window counts from it when the last trip is the one moving. */
  priorDeliveryDate: string | null;
  /** Weekday keys (e.g. ["mon","wed","fri"]) the plan delivers on. */
  deliveryWeekdays: string[];
  /** Weekdays the customer eats; null for legacy plans (every day the plan delivers or carries). */
  eatingWeekdays?: string[] | null;
  /** False when the meal has no weekend dish: Sat/Sun can't be eating days. */
  servesWeekends?: boolean;
  /** The meal size's allowed days; null = every day. Move and the staff pickers grey the rest. */
  mealDays?: DayOfWeek[] | null;
  /** Weekly limits of a meal plan; null for a day order. */
  quantity: { weeklyUnits: number; maxWeeks: number | null } | null;
};

// AUTH-FREE core: callers MUST have already gated (assertCanManageOrder for /me, requirePermission for
// /dashboard). Use myTiffinCounts from customer code — it adds the ownership check.
export async function orderTiffinCounts(db: Db, orderPublicId: string): Promise<TiffinCounts> {
  const [order] = await db
    .select({
      id: s.orders.id,
      mealSizeId: s.orders.mealSizeId,
      tiffinCount: s.orders.tiffinCount,
      complimentaryTiffins: s.orders.complimentaryTiffins,
      persons: s.orders.persons,
      includeSaturday: s.orders.includeSaturday,
      includeSunday: s.orders.includeSunday,
      eatingDays: s.orders.eatingDays,
      ordering: s.orders.ordering,
      unitsPerDelivery: s.orders.unitsPerDelivery,
      planType: s.plans.planType,
      frequencyKey: s.deliveryFrequencies.key,
      weekdays: s.deliveryFrequencies.weekdays,
      maxWeeksPerDelivery: s.foodCategories.maxWeeksPerDelivery,
    })
    .from(s.orders)
    .innerJoin(s.plans, eq(s.orders.planId, s.plans.id))
    .innerJoin(s.deliveryFrequencies, eq(s.orders.frequencyId, s.deliveryFrequencies.id))
    .leftJoin(s.foodCategories, eq(s.foodCategories.key, s.plans.foodCategory))
    .where(eq(s.orders.id, orderPublicId))
    .limit(1);
  if (!order) throw new NotFoundError("Subscription not found");

  const [rows, facts] = await Promise.all([
    db
      .select({
        id: s.deliveries.id,
        status: s.deliveries.status,
        cutoffAt: s.deliveries.cutoffAt,
        makeupForDeliveryId: s.deliveries.makeupForDeliveryId,
        holidayExtraForDeliveryId: s.deliveries.holidayExtraForDeliveryId,
        pooledAt: s.deliveries.pooledAt,
        mergedIntoDeliveryId: s.deliveries.mergedIntoDeliveryId,
        deliveryDate: s.deliveries.deliveryDate,
        tiffinUnits: s.deliveries.tiffinUnits,
        optimoCompletionStatus: s.deliveries.optimoCompletionStatus,
      })
      .from(s.deliveries)
      .where(eq(s.deliveries.orderId, order.id)),
    mealSizeFacts(db, order.mealSizeId),
  ]);

  const delivered = deliveredTiffinCount(rows as unknown as DeliveryForCounts[]);
  // A day whose tiffin went to another row is not the last one (HOLDS_DAY).
  const { last: lastDeliveryDate, prior: priorDeliveryDate } = liveDeliveryDates(rows);
  const deliveryWeekdays = planDeliveryDays(order, { key: order.frequencyKey, weekdays: order.weekdays as DayOfWeek[] | null }, { weekdaysOnly: true });

  const total = order.tiffinCount + order.complimentaryTiffins;
  const scheduled = scheduledTiffinCount(rows as unknown as Parameters<typeof scheduledTiffinCount>[0]);
  return {
    total,
    complimentary: order.complimentaryTiffins,
    delivered,
    remaining: total - delivered,
    scheduled,
    unscheduled: Math.max(0, total - delivered - scheduled),
    persons: order.persons,
    lastDeliveryDate,
    priorDeliveryDate,
    deliveryWeekdays,
    eatingWeekdays: order.eatingDays?.length ? (order.eatingDays as string[]) : null,
    servesWeekends: facts?.servesWeekends ?? false,
    mealDays: facts?.allowedDays ?? null,
    quantity: isQuantityOrder(order) ? { weeklyUnits: weeklyUnitsOf(order.unitsPerDelivery), maxWeeks: weeksCap(order.maxWeeksPerDelivery) } : null,
  };
}

// Ownership-checked counts for the customer header. Staff read via orderTiffinCounts directly
// (the dashboard page already gates with requirePermission).
export async function myTiffinCounts(db: Db, userId: string, orderPublicId: string): Promise<TiffinCounts> {
  await assertOwnsOrder(db, userId, orderPublicId); // IDOR gate — before the read
  return orderTiffinCounts(db, orderPublicId);
}

export type RenewalWindow = { earliestStart: string | null; lastTiffin: string | null };

/** When a new plan may start and why: the running plans' last tiffin date (null when nothing runs). */
export async function myRenewalWindow(db: Db, userId: string, foodCategory: string): Promise<RenewalWindow> {
  const [earliestStart, lastTiffin] = await Promise.all([earliestNewPlanStart(db, userId, foodCategory), lastRunningTiffinDate(db, userId, foodCategory)]);
  return { earliestStart, lastTiffin };
}

/** `myRenewalWindow` for each food category: a plan of one category never waits on another's. */
export async function myRenewalWindows(db: Db, userId: string, categories: readonly string[]): Promise<Record<string, RenewalWindow>> {
  const keys = [...new Set(categories)];
  const wins = await Promise.all(keys.map((c) => myRenewalWindow(db, userId, c)));
  return Object.fromEntries(keys.map((c, i) => [c, wins[i]!]));
}

/** Original delivery id -> the day its tiffin moved to: the picked eat day for a single-day make-up, the make-up's date otherwise, or the first day a holiday added for it. */
export async function makeupSourceIdsForOrder(db: Db, orderPublicId: string): Promise<Map<string, string>> {
  const order = await orderRefByPublicId(db, orderPublicId);
  if (!order) return new Map();
  const rows = await db
    .select({ src: s.deliveries.makeupForDeliveryId, extraFor: s.deliveries.holidayExtraForDeliveryId, deliveryDate: s.deliveries.deliveryDate, coversDates: s.deliveries.coversDates })
    .from(s.deliveries)
    .where(and(eq(s.deliveries.orderId, order.id), or(isNotNull(s.deliveries.makeupForDeliveryId), isNotNull(s.deliveries.holidayExtraForDeliveryId))))
    .orderBy(asc(s.deliveries.deliveryDate));
  const out = new Map<string, string>();
  for (const r of rows) {
    // A closed holiday day may have several added days; the earliest is where its tiffins start.
    const key = (r.src ?? r.extraFor)!;
    if (!out.has(key)) out.set(key, r.src != null && r.coversDates?.length === 1 ? r.coversDates[0]! : r.deliveryDate);
  }
  return out;
}

export async function myPausePanel(db: Db, userId: string, orderPublicId: string) {
  await assertOwnsOrder(db, userId, orderPublicId); // IDOR gate — before the read
  const row = await orderRefByPublicId(db, orderPublicId);
  if (!row) throw new NotFoundError("Subscription not found");
  const [limits, usage] = await Promise.all([getPauseLimitsForDisplay(db, row.id, row.durationWeeks), getPauseUsage(db, row.id)]);
  return { limits, usage };
}

export type WaitlistedSubscription = {
  publicId: string; planName: string; mealSizeName: string;
  daysPerWeek: number; status: "waitlisted" | "pending";
  fullName: string; addressLine: string; city: string; postalCode: string;
  /** The unpaid card payment holding a pending order; `expired` once its link has lapsed (expiresAt <= now). */
  pay: { publicId: string; expired: boolean } | null;
};

// Waitlisted/pending orders have NO materialized deliveries, so they are absent
// from myActiveSubscriptions (active/paused only). Surfaced separately so the
// logged-in customer sees their pending order instead of a blank "no orders".
export async function myWaitlistedSubscriptions(db: Db, userId: string, now = Date.now()): Promise<WaitlistedSubscription[]> {
  const rows = await db
    .select({
      id: s.orders.id, publicId: s.orders.id, planName: s.plans.name, mealSizeName: s.mealSizes.name,
      daysPerWeek: s.deliveryFrequencies.daysPerWeek, status: s.orders.status,
      fullName: s.orders.fullName, addressLine: s.orders.addressLine, city: s.orders.city, postalCode: s.orders.postalCode,
    })
    .from(s.orders)
    .innerJoin(s.plans, eq(s.orders.planId, s.plans.id))
    .innerJoin(s.mealSizes, eq(s.orders.mealSizeId, s.mealSizes.id))
    .innerJoin(s.deliveryFrequencies, eq(s.orders.frequencyId, s.deliveryFrequencies.id))
    .where(and(eq(s.orders.userId, userId), inArray(s.orders.status, [...UNSTARTED])));
  const pays = rows.length
    ? await db
        .select({ orderId: s.payments.orderId, publicId: s.payments.id, expiresAt: s.payments.expiresAt })
        .from(s.payments)
        .where(and(
          sql`${s.payments.orderId} in (select value from json_each(${JSON.stringify(rows.map((r) => r.id))}))`,
          eq(s.payments.method, "stripe"),
          eq(s.payments.status, "awaiting_payment"),
          planPaymentSql,
        ))
        .orderBy(desc(s.payments.createdAt), sql`${s.payments}.rowid desc`)
    : [];
  return rows.map(({ id, ...r }) => {
    const p = pays.find((x) => x.orderId === id);
    return {
      ...r,
      status: r.status as "waitlisted" | "pending",
      pay: p ? { publicId: p.publicId, expired: p.expiresAt != null && p.expiresAt <= now } : null,
    };
  });
}

export type EndedPlan = {
  publicId: string; planName: string; mealSizeName: string;
  status: "completed" | "cancelled";
  /** A WordPress plan whose old-site balance was corrected against OptimoRoute. */
  corrected: boolean;
  total: number; delivered: number;
  deliveredDates: string[];
};

// The customer's most recent plan that is over or cancelled, shown on the no-plan screen so they
// can see why nothing is scheduled. A cancelled plan that never delivered (a duplicate or a
// refund) is skipped: there is nothing to explain.
export async function myEndedPlan(db: Db, userId: string): Promise<EndedPlan | null> {
  const candidates = await db
    .select({ id: s.orders.id, publicId: s.orders.id, deploymentId: s.orders.deploymentId, status: s.orders.status, tiffinCount: s.orders.tiffinCount, complimentaryTiffins: s.orders.complimentaryTiffins, planName: s.plans.name, mealSizeName: s.mealSizes.name })
    .from(s.orders)
    .innerJoin(s.plans, eq(s.orders.planId, s.plans.id))
    .innerJoin(s.mealSizes, eq(s.orders.mealSizeId, s.mealSizes.id))
    .where(and(eq(s.orders.userId, userId), inArray(s.orders.status, [...ENDED])))
    .orderBy(desc(s.orders.updatedAt), sql`${s.orders}.rowid desc`)
    .limit(5);
  for (const o of candidates) {
    const rows = await db
      .select({ deliveryDate: s.deliveries.deliveryDate, status: s.deliveries.status, tiffinUnits: s.deliveries.tiffinUnits, optimoCompletionStatus: s.deliveries.optimoCompletionStatus })
      .from(s.deliveries)
      .where(eq(s.deliveries.orderId, o.id))
      .orderBy(asc(s.deliveries.deliveryDate));
    const done = rows.filter((r) => r.status === "scheduled" && r.optimoCompletionStatus === "success");
    if (done.length === 0) continue;
    const [correction] = isWordpressImport(o)
      ? await db.select({ id: s.orderActivities.id }).from(s.orderActivities)
        .where(and(eq(s.orderActivities.orderId, o.id), or(
          sql`${s.orderActivities.note} like 'WordPress balance correction%'`,
          sql`${s.orderActivities.note} like 'Plan reconciliation (WordPress%'`,
        )))
        .limit(1)
      : [];
    return {
      publicId: o.publicId, planName: o.planName, mealSizeName: o.mealSizeName,
      status: o.status as "completed" | "cancelled",
      corrected: correction != null,
      total: o.tiffinCount + o.complimentaryTiffins,
      delivered: done.reduce((n, r) => n + r.tiffinUnits, 0),
      deliveredDates: done.map((r) => r.deliveryDate),
    };
  }
  return null;
}

export type SubSummary = {
  publicId: string;
  planName: string;
  foodCategory: string;
  mealSizeName: string;
  daysPerWeek: number;
  status: string;
  createdAt: number;
  startDate: string;
};

// All of a customer's subscriptions across every status, newest first — for the
// "you already have" summary on /subscribe. Rejected-payment plans are omitted
// (customer starts a new order). Status is the shared display vocabulary
// (Active / Payment review / Completed), not raw DB order_status.
export async function mySubscriptionsSummary(db: Db, userId: string): Promise<SubSummary[]> {
  const rows = await db
    .select({
      id: s.orders.id,
      publicId: s.orders.id,
      planName: s.plans.name,
      foodCategory: s.plans.foodCategory,
      mealSizeName: s.mealSizes.name,
      daysPerWeek: s.deliveryFrequencies.daysPerWeek,
      status: s.orders.status,
      createdAt: s.orders.createdAt,
      startDate: s.orders.startDate,
    })
    .from(s.orders)
    .innerJoin(s.plans, eq(s.orders.planId, s.plans.id))
    .innerJoin(s.mealSizes, eq(s.orders.mealSizeId, s.mealSizes.id))
    .innerJoin(s.deliveryFrequencies, eq(s.orders.frequencyId, s.deliveryFrequencies.id))
    .where(eq(s.orders.userId, userId))
    .orderBy(desc(s.orders.createdAt), sql`${s.orders}.rowid desc`);

  const payByOrder = await orderPaymentStatuses(db, rows.map((r) => r.id));
  return rows
    .filter((r) => !isHiddenFromCustomer(payByOrder.get(r.id) ?? []))
    .map((r) => ({
      publicId: r.publicId,
      planName: r.planName,
      foodCategory: r.foodCategory,
      mealSizeName: r.mealSizeName,
      daysPerWeek: r.daysPerWeek,
      status: orderDisplayStatus(r.status, payByOrder.get(r.id) ?? []),
      createdAt: r.createdAt,
      startDate: r.startDate,
    }));
}

// Reuse resolveDeliveryMeal's own return shape for a single day — one implementation of
// "what a subscriber receives" (resolveCategoriesForDay), never a parallel type.
export type ResolvedMeal = ResolvedCategory[];
export type MealOption = { category: string; dishId: string; name: string; image: FileDetail | null };
/** One category swap applied to one eating day of a trip. */
export type AppliedSwap = { publicId: string; fromCategory: string; toCategory: string; qtyFrom: number; qtyTo: number; fromRow: number | null; receiveTu: number | null };
/** Per-eating-day swap state for a trip; a plain day has a single entry (its own date). */
export type EatingDaySwaps = {
  date: string;
  appliedSwaps: AppliedSwap[];
  /** Pairs the swap sheet may offer (already filtered to this meal size and plan); same for every day of the order. */
  swapPairs: { fromCategory: string; toCategory: string; exchangeOverrides?: ExchangeOverride[]; naturalFallback?: boolean; receivesMissing?: boolean }[];
};
export type CalendarMeals = { state: MealState; units: number; dishes: { dishPublicId: string; name: string; chosen: number; auto: number }[] };

/** Dish counts of meal deliveries, keyed by delivery id, with the dishes named for the screen. */
async function calendarMeals(db: Db, userId: string, deliveryIds: string[], deps: CalendarDeps, now: number): Promise<Map<string, CalendarMeals>> {
  if (deliveryIds.length === 0) return new Map();
  const counts = await readMealCounts(db, deps, { kind: "customer", userId }, deliveryIds, now, (err, deliveryId) => log.error({ err, deliveryId }, "fill meal counts failed"));
  const dishIds = [...new Set([...counts.values()].flatMap((c) => [...c.listed, ...c.meals.map((m) => m.dishId)]))];
  const names = await dishNames(db, dishIds);
  return new Map([...counts].map(([id, c]) => {
    const counted = new Map(c.meals.map((m) => [m.dishId, m]));
    // Every dish on the menu, so staff can move a meal onto one that has none yet.
    const every = [...c.listed.map((dishId) => counted.get(dishId) ?? { dishId, chosen: 0, auto: 0 }), ...c.meals.filter((m) => !c.listed.includes(m.dishId))];
    return [id, {
      state: c.state,
      units: c.units,
      dishes: every.map((m) => ({ dishPublicId: m.dishId, name: names.get(m.dishId)!, chosen: m.chosen, auto: m.auto })),
    }];
  }));
}

export type CalendarDay = {
  /** Name of the holiday that closed this trip. */
  holidayName?: string | null;
  /** Dates of the ordinary deliveries a holiday added for this trip, earliest first. */
  holidayExtras?: string[];
  date: string;
  status: "scheduled" | "paused" | "skipped" | "cancelled";
  locked: boolean;
  isMakeup: boolean;
  /** Released menu_week publicId; null when the delivery exists but that week's menu isn't out yet. */
  menuWeekId: string | null;
  meal: ResolvedMeal | null;
  options: MealOption[];
  /** Tiffins this trip carries (persons x covered days). */
  units?: number;
  /** Eating days the trip carries; a single entry for a plain day. */
  covers?: string[];
  /** Eating days on this trip that carry a second tiffin. */
  extras?: string[];
  /** "Covers Mon + Tue"; null for a plain day. */
  coversLabel?: string | null;
  /** Delivery date of the trip this row was merged into ("Combined into Wed's delivery"); null otherwise. */
  combinedInto?: string | null;
  /** Every tiffin left this row (merged away or replaced by a make-up): a move may land on its date again. */
  emptied?: boolean;
  /** Tiffins moved onto this trip (null from = from the pool) and off it, by eat date. */
  movesIn?: { from: string | null; to: string }[];
  movesOut?: { from: string | null; to: string }[];
  /** One entry per covered eating day, in date order. Swaps here apply only to that day; lock follows the trip's cutoff (`locked`). */
  eatingDays?: EatingDaySwaps[];
  /** Resolved meal per covered eating day other than the trip's own date (a carried day has no row of its own). */
  carriedMeals?: Record<string, ResolvedMeal>;
  /** Eating days this trip carries (covers_dates length); 1 for legacy single-day rows. */
  coverCount?: number;
  /** Staff's reason when this is a free tiffin; null for a paid one. */
  complimentaryNote?: string | null;
  /** Dish counts on a meal plan's delivery; null on a day order and on a row merged away. */
  meals?: CalendarMeals | null;
};

// Day-cell aggregator for the customer calendar (this week + next week).
export async function myCalendar(
  db: Db,
  userId: string,
  orderPublicId: string,
  range: { from: string; until: string },
  now = Date.now(),
  deps: CalendarDeps = d1CalendarDeps(db),
): Promise<CalendarDay[]> {
  await assertOwnsOrder(db, userId, orderPublicId); // IDOR gate — before any read

  const [[order], allRows] = await Promise.all([
    db
      .select({
        id: s.orders.id,
        planId: s.orders.planId,
        mealSizeId: s.orders.mealSizeId,
        categoryCounts: s.orders.categoryCounts,
        persons: s.orders.persons,
        ordering: s.orders.ordering,
        planType: s.plans.planType,
        foodCategory: s.plans.foodCategory,
        planKey: s.plans.key,
      })
      .from(s.orders)
      .innerJoin(s.plans, eq(s.orders.planId, s.plans.id))
      .where(eq(s.orders.id, orderPublicId))
      .limit(1),
    myDeliveries(db, userId, range.from, range.until),
  ]);
  if (!order) throw new NotFoundError("Subscription not found");

  const rows = allRows.filter((r) => r.orderPublicId === orderPublicId);
  if (rows.length === 0) return [];

  // Only released weeks are ever shown: an unreleased next-week has no menu to resolve against,
  // so its delivery days are simply absent from the calendar rather than rendered blank.
  const weekStarts = [...new Set(rows.map((r) => weekStartFor(r.deliveryDate, order.planType)))];
  const rowIds = rows.map((r) => r.id);
  const rowIdsJson = JSON.stringify(rowIds);
  // Merged-source rows carry no tiffins of their own — say where they went.
  const mergeTargetIds = [...new Set(rows.flatMap((r) => (r.mergedIntoDeliveryId ? [r.mergedIntoDeliveryId] : [])))];

  const [releasedWeeks, cats, planDishIds, mergeTargets, extrasById, moves, replacedRows, swapPairs, swapRows] = await Promise.all([
    getReleasedWeeks(db, weekStarts, order.foodCategory),
    forFoodCategory(db, order.foodCategory),
    allowedDishIdsForMealSize(db, order.mealSizeId),
    mergeTargetIds.length === 0
      ? Promise.resolve([])
      : Promise.all(
          chunks(mergeTargetIds).map((c) =>
            db.select({ id: s.deliveries.id, deliveryDate: s.deliveries.deliveryDate }).from(s.deliveries).where(inArray(s.deliveries.id, c)),
          ),
        ).then((a) => a.flat()),
    loadExtraDates(db, rowIds),
    db
      .select({ fromId: s.deliveryMoves.fromDeliveryId, toId: s.deliveryMoves.toDeliveryId, from: s.deliveryMoves.fromEatDate, to: s.deliveryMoves.toEatDate })
      .from(s.deliveryMoves)
      .where(sql`(${s.deliveryMoves.toDeliveryId} in (select value from json_each(${rowIdsJson})) or ${s.deliveryMoves.fromDeliveryId} in (select value from json_each(${rowIdsJson})))`),
    db
      .select({ makeupForDeliveryId: s.deliveries.makeupForDeliveryId, holidayExtraForDeliveryId: s.deliveries.holidayExtraForDeliveryId, deliveryDate: s.deliveries.deliveryDate })
      .from(s.deliveries)
      .where(sql`(${s.deliveries.makeupForDeliveryId} in (select value from json_each(${rowIdsJson})) or ${s.deliveries.holidayExtraForDeliveryId} in (select value from json_each(${rowIdsJson})))`)
      .orderBy(asc(s.deliveries.deliveryDate)),
    swapPairsForMealSize(db, order.mealSizeId),
    db
      .select({
        deliveryId: s.deliveryCategorySwaps.deliveryId,
        publicId: s.deliveryCategorySwaps.id,
        fromCategory: s.deliveryCategorySwaps.fromCategory,
        toCategory: s.deliveryCategorySwaps.toCategory,
        qtyFrom: s.deliveryCategorySwaps.qtyFrom,
        qtyTo: s.deliveryCategorySwaps.qtyTo,
        fromRow: s.deliveryCategorySwaps.fromRow,
        receiveTu: s.deliveryCategorySwaps.receiveTu,
        forDate: s.deliveryCategorySwaps.forDate,
      })
      .from(s.deliveryCategorySwaps)
      .where(sql`${s.deliveryCategorySwaps.deliveryId} in (select value from json_each(${rowIdsJson}))`)
      .orderBy(asc(s.deliveryCategorySwaps.createdAt), sql`${s.deliveryCategorySwaps}.rowid`),
  ]);
  const weekByStart = new Map(releasedWeeks.map((w) => [w.weekStart, w]));
  // A category the plan doesn't include (categoryCounts[key] absent or 0) is never offered,
  // even if it's marked selectable in general — matches resolveCategoriesForDay's own count gate.
  const selectableCats = cats.filter((c) => c.selectable && (order.categoryCounts?.[c.key] ?? 0) > 0);
  const targetDateById = new Map(mergeTargets.map((t) => [t.id, t.deliveryDate]));
  const replaced = handedOnIds(replacedRows);
  const quantity = isQuantityOrder(order);
  const mealsById = quantity ? await calendarMeals(db, userId, rows.filter((r) => !r.mergedIntoDeliveryId).map((r) => r.id), deps, now) : null;
  // A move records no unit count: a meal delivery moves whole, so its source row still holds what moved.
  const fromIds = quantity ? [...new Set(moves.flatMap((m) => (m.fromId ? [m.fromId] : [])))] : [];
  const movedUnits = new Map(
    fromIds.length
      ? (await Promise.all(
          chunks(fromIds).map((c) =>
            db.select({ id: s.deliveries.id, units: s.deliveries.tiffinUnits }).from(s.deliveries).where(inArray(s.deliveries.id, c)),
          ),
        )).flat().map((r) => [r.id, r.units])
      : [],
  );
  const extrasBySource = new Map<string, string[]>();
  for (const r of replacedRows) if (r.holidayExtraForDeliveryId != null) extrasBySource.set(r.holidayExtraForDeliveryId, [...(extrasBySource.get(r.holidayExtraForDeliveryId) ?? []), r.deliveryDate]);

  const tripFields = (row: CustomerDelivery) => {
    const covers = coveredDates(row);
    return {
      // A cancelled row is void too: moving onto its day drops it (dropVoidRows).
      emptied: row.status === "cancelled" || (row.status !== "scheduled" && (row.mergedIntoDeliveryId != null || replaced.has(row.id))),
      // A moved day carries one tiffin per person.
      movesIn: moves.filter((m) => m.toId === row.id).map(({ fromId, from, to }) => ({ from, to, units: (fromId && movedUnits.get(fromId)) || order.persons })),
      // Same-row moves count too: Mon's tiffin moved to Tue on Monday's truck still leaves Monday reading "Out to Tue".
      movesOut: moves.filter((m) => m.fromId === row.id).map(({ from, to }) => ({ from, to })),
      units: row.mergedIntoDeliveryId ? 0 : row.tiffinUnits,
      covers,
      extras: row.mergedIntoDeliveryId ? [] : (extrasById.get(row.id) ?? []),
      coversLabel: row.mergedIntoDeliveryId ? null : formatCoversLabel(covers),
      combinedInto: row.mergedIntoDeliveryId ? (targetDateById.get(row.mergedIntoDeliveryId) ?? null) : null,
      complimentaryNote: row.complimentaryNote,
      holidayName: row.holidayName ?? null,
      holidayExtras: extrasBySource.get(row.id) ?? [],
      cutoffAt: Number(row.cutoffAt),
    };
  };

  const swapFields = (row: CustomerDelivery) => ({
    eatingDays: coveredDates(row).map((date): EatingDaySwaps => ({
      date,
      swapPairs,
      appliedSwaps: swapRows
        .filter((sw) => sw.deliveryId === row.id && swapAppliesTo(sw.forDate, row.deliveryDate, date))
        .map(({ publicId, fromCategory, toCategory, qtyFrom, qtyTo, fromRow, receiveTu }) => ({ publicId, fromCategory, toCategory, qtyFrom, qtyTo, fromRow, receiveTu })),
    })),
  });

  const loadWeek = weekLoader(db);
  // One per calendar load: every carried day shares the order's plan and meal-size lookups.
  const mealCache = createMealResolveCache(db);
  const carriedFields = async (row: CustomerDelivery) => {
    const carried = await Promise.all(
      coveredDates(row)
        .filter((date) => date !== row.deliveryDate)
        .map(async (date) => {
          const w = await loadWeek(date, order.foodCategory, order.planType);
          if (!w) return null;
          const daySwaps = swapRows.filter((sw) => sw.deliveryId === row.id && swapAppliesTo(sw.forDate, row.deliveryDate, date));
          return [date, await resolveTripDay(db, order, w, date, 1, daySwaps, mealCache)] as const;
        }),
    );
    const carriedMeals: Record<string, ResolvedMeal> = {};
    for (const c of carried) if (c) carriedMeals[c[0]] = c[1];
    return { carriedMeals };
  };

  const shownWeeks = quantity ? [] : [...new Map(rows.flatMap((r) => {
    const w = weekByStart.get(weekStartFor(r.deliveryDate, order.planType));
    return w ? [[w.id, w] as const] : [];
  })).values()];
  const perWeek = await Promise.all(
    shownWeeks.map(async (week) => {
      const [resolved, items] = await Promise.all([
        resolveDeliveryMealsForWeek(db, { id: order.id, planId: order.planId, mealSizeId: order.mealSizeId, categoryCounts: order.categoryCounts }, { id: week.id, weekStart: week.weekStart }, order.persons, undefined, undefined, undefined, mealCache),
        mealCache.weekItems(week.id),
      ]);
      return [week.id, { resolved, items }] as const;
    }),
  );
  const byWeek = new Map(perWeek);

  return Promise.all(rows.map(async (row): Promise<CalendarDay> => {
    const week = weekByStart.get(weekStartFor(row.deliveryDate, order.planType));
    if (mealsById) {
      return {
        date: row.deliveryDate,
        status: row.status as CalendarDay["status"],
        locked: isCutoffPassed(row.cutoffAt, now),
        isMakeup: row.isMakeup,
        menuWeekId: week?.publicId ?? null,
        meal: null,
        options: [],
        ...tripFields(row),
        eatingDays: [],
        carriedMeals: {},
        coverCount: 1,
        meals: mealsById.get(row.id) ?? null,
      };
    }
    const carried = await carriedFields(row);
    if (!week) {
      return {
        date: row.deliveryDate,
        status: row.status as CalendarDay["status"],
        locked: isCutoffPassed(row.cutoffAt, now),
        isMakeup: row.isMakeup,
        menuWeekId: null,
        meal: null,
        options: [],
        ...tripFields(row),
        ...swapFields(row),
        ...carried,
        coverCount: coveredDates(row).length,
      };
    }

    const { resolved: weekResolved, items: weekItems } = byWeek.get(week.id)!;
    // Explicit-UTC parse (the mandatory `Z`): local-midnight parsing shifts the weekday.
    const dayOfWeek = weekdayKey(isoToUtcDate(row.deliveryDate));
    const meal = weekResolved.get(resolvedMealsWeekKey(dayOfWeek, 1)) ?? null;

    const dayItems = weekItems.filter((i) => i.dayOfWeek === dayOfWeek);
    const options: MealOption[] = selectableCats.flatMap((c) =>
      dayItems
        .filter((i) => i.slot === c.key && planDishIds.has(i.dishId))
        .map((i) => ({ category: c.key, dishId: i.publicId, name: i.name, image: i.image ?? null })),
    );

    return {
      date: row.deliveryDate,
      status: row.status as CalendarDay["status"],
      locked: isCutoffPassed(row.cutoffAt, now),
      isMakeup: row.isMakeup,
      menuWeekId: week.publicId,
      meal,
      options,
      ...tripFields(row),
      ...swapFields(row),
      ...carried,
      coverCount: coveredDates(row).length,
    };
  }));
}
