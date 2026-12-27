import { ValidationError } from "@foundry/commons";
import { and, asc, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { weeksCap } from "@/lib/catalog/templates";
import { isQuantityOrder } from "@/lib/orders/ordering";
import { weekStartFor } from "@/lib/menu/week";
import { coveredDates } from "@/lib/deliveries/schedule/coverage";
import { planDeliveryDays, type DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { ONGOING } from "@/lib/orders/status";
import { isWeeklyOption } from "@/lib/schedule/weekly";
import type { CutoffSettings } from "@/lib/settings/cutoff-hour";
import { APP_DEFAULTS } from "@/db/schema/app-defaults";
import type { CalendarDeps } from "./deps";
import type { OrderRow } from "./calendar";

/** Plan category of an order: its plan's food category. */
async function planOf(db: Db, order: OrderRow) {
  const [plan] = await db.select({ foodCategory: s.plans.foodCategory, planType: s.plans.planType }).from(s.plans).where(eq(s.plans.id, order.planId)).limit(1);
  if (!plan) throw new ValidationError("Plan not found");
  return plan;
}

async function weeksCapOf(db: Db, order: OrderRow): Promise<number> {
  const [cat] = await db.select({ own: s.foodCategories.maxWeeksPerDelivery }).from(s.foodCategories)
    .innerJoin(s.plans, eq(s.plans.foodCategory, s.foodCategories.key)).where(eq(s.plans.id, order.planId)).limit(1);
  return weeksCap(cat?.own);
}

async function freqOf(db: Db, order: OrderRow) {
  const [freq] = await db.select({ key: s.deliveryFrequencies.key, daysPerWeek: s.deliveryFrequencies.daysPerWeek, weekdays: s.deliveryFrequencies.weekdays })
    .from(s.deliveryFrequencies).where(eq(s.deliveryFrequencies.id, order.frequencyId)).limit(1);
  if (!freq) throw new ValidationError("Delivery frequency not found");
  return { key: freq.key, daysPerWeek: freq.daysPerWeek, weekdays: (freq.weekdays ?? null) as DayOfWeek[] | null };
}

/** The meal size's allowed days (Catalog → Meal sizes); null when it has none, i.e. every day. */
async function allowedDaysOf(db: Db, mealSizeId: string): Promise<DayOfWeek[] | null> {
  const [row] = await db.select({ days: s.mealSizes.allowedDays }).from(s.mealSizes).where(eq(s.mealSizes.id, mealSizeId)).limit(1);
  return row?.days?.length ? (row.days as DayOfWeek[]) : null;
}

/** Cutoff rules of the order's food category, read fresh: delivery rows are re-stamped from these, so a stale copy is worse than one more read. */
async function cutoffFor(db: Db, order: OrderRow): Promise<CutoffSettings> {
  const [[row], changes, categories, plan] = await Promise.all([
    db.select({ timezone: s.app.timezone, cutoffHour: s.app.cutoffHour }).from(s.app).limit(1),
    db.select({ fromDate: s.cutoffChanges.fromDate, untilDate: s.cutoffChanges.untilDate, hour: s.cutoffChanges.hour, createdAt: s.cutoffChanges.createdAt })
      .from(s.cutoffChanges).where(isNull(s.cutoffChanges.cancelledAt)).orderBy(asc(s.cutoffChanges.createdAt), asc(s.cutoffChanges.id)),
    db.select({ key: s.foodCategories.key, weekday: s.foodCategories.cutoffWeekday, hour: s.foodCategories.cutoffHour }).from(s.foodCategories),
    planOf(db, order),
  ]);
  const weekly = categories.find((c) => c.key === plan.foodCategory && c.weekday && c.hour != null);
  return {
    baseCutoffHour: row?.cutoffHour ?? APP_DEFAULTS.cutoffHour,
    cutoffChanges: changes,
    timezone: row?.timezone ?? APP_DEFAULTS.timezone,
    weekly: weekly ? { weekday: weekly.weekday!, hour: weekly.hour! } : null,
  } as CutoffSettings;
}

/** The dishes of the order's food category on the week a date falls in, in menu order, limited to what the meal size may serve; null when that week is not released. */
async function listedDishes(db: Db, order: OrderRow, date: string): Promise<string[] | null> {
  const plan = await planOf(db, order);
  const [cat] = await db.select({ template: s.foodCategories.template }).from(s.foodCategories).where(eq(s.foodCategories.key, plan.foodCategory)).limit(1);
  const weekStart = weekStartFor(date, cat?.template ?? "tiffin");
  const [week] = await db.select({ id: s.menuWeeks.id }).from(s.menuWeeks)
    .where(and(eq(s.menuWeeks.weekStart, weekStart), eq(s.menuWeeks.foodCategory, plan.foodCategory), eq(s.menuWeeks.status, "released"))).limit(1);
  if (!week) return null;
  const items = await db.select({ dishId: s.menuItems.dishId }).from(s.menuItems)
    .innerJoin(s.dishCategories, eq(s.dishCategories.id, s.menuItems.categoryId))
    .where(eq(s.menuItems.menuWeekId, week.id))
    .orderBy(asc(s.dishCategories.sortOrder), asc(s.menuItems.position), asc(s.menuItems.dishId));
  // A dish belongs to one plan; a meal size may serve every plan its item rows target (a non-veg thali can carry a veg sabzi row). Food-safety filter.
  const plans = db.selectDistinct({ planId: s.mealSizeItems.planId }).from(s.mealSizeItems).where(eq(s.mealSizeItems.mealSizeId, order.mealSizeId));
  const allowed = new Set((await db.select({ id: s.dishes.id }).from(s.dishes).where(inArray(s.dishes.planId, plans))).map((d) => d.id));
  return [...new Set(items.map((i) => i.dishId))].filter((id) => allowed.has(id));
}

/** The real read-only facts behind calendar work, read straight from D1. Each call reads fresh. */
export function d1CalendarDeps(db: Db): CalendarDeps {
  return {
    settings: (order) => cutoffFor(db, order),
    freq: (order) => freqOf(db, order),
    isWeekly: async (order) => isWeeklyOption({ weekdays: (await freqOf(db, order)).weekdays }),
    mealSize: async (order) => {
      const allowedDays = await allowedDaysOf(db, order.mealSizeId);
      // Only a category flagged as a weekend dish can be eaten on Sat/Sun.
      const [row] = await db.select({ id: s.mealSizeItems.id }).from(s.mealSizeItems)
        .innerJoin(s.dishCategories, eq(s.dishCategories.key, s.mealSizeItems.category))
        .where(and(eq(s.mealSizeItems.mealSizeId, order.mealSizeId), eq(s.dishCategories.weekend, true))).limit(1);
      return { allowedDays, servesWeekends: row != null };
    },
    planDays: async (order, o = {}) => {
      const [freq, allowed] = await Promise.all([freqOf(db, order), allowedDaysOf(db, order.mealSizeId)]);
      return new Set(planDeliveryDays(order, { key: freq.key, weekdays: freq.weekdays }, { ...o, allowed }));
    },
    otherPlans: async (order) => {
      const trips = new Map<string, string>();
      const eats = new Set<string>();
      if (order.userId != null) {
        const plan = await planOf(db, order);
        const rows = await db.select({ deliveryDate: s.deliveries.deliveryDate, coversDates: s.deliveries.coversDates, startDate: s.orders.startDate })
          .from(s.deliveries).innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId)).innerJoin(s.plans, eq(s.plans.id, s.orders.planId))
          .where(and(
            eq(s.orders.userId, order.userId), eq(s.plans.foodCategory, plan.foodCategory), ne(s.orders.id, order.id),
            inArray(s.orders.status, [...ONGOING]), inArray(s.deliveries.status, ["scheduled", "paused"]), isNull(s.deliveries.mergedIntoDeliveryId),
          ));
        for (const r of rows) {
          if (!trips.has(r.deliveryDate)) trips.set(r.deliveryDate, r.startDate);
          for (const d of coveredDates(r)) eats.add(d);
        }
      }
      return { onTrip: (date) => trips.get(date) ?? null, onEat: (date) => eats.has(date) };
    },
    moveEnv: async (order) => {
      const [limits] = await db.select({ maxTiffinsPerTrip: s.app.maxTiffinsPerTrip, moveWindowDays: s.app.moveWindowDays }).from(s.app).limit(1);
      return {
        maxWeeksPerDelivery: isQuantityOrder(order) ? await weeksCapOf(db, order) : null,
        maxTiffinsPerTrip: limits?.maxTiffinsPerTrip ?? APP_DEFAULTS.maxTiffinsPerTrip,
        moveWindowDays: limits?.moveWindowDays ?? APP_DEFAULTS.moveWindowDays,
        listedDishes: (date) => listedDishes(db, order, date),
      };
    },
    // The plan's own payments, newest first: an add-on request is not part of what the plan was paid.
    paymentStatuses: async (order) => (await db.select({ status: s.payments.status }).from(s.payments)
      .where(and(eq(s.payments.orderId, order.id), isNull(s.payments.addonRequest))).orderBy(desc(s.payments.createdAt), desc(s.payments.id))).map((r) => r.status),
    pauseLimits: async (order) => {
      const [[pkg], [defs]] = await Promise.all([
        db.select({ maxPauses: s.durationPackages.maxPauses, maxPauseDaysTotal: s.durationPackages.maxPauseDaysTotal, maxPauseStretchDays: s.durationPackages.maxPauseStretchDays })
          .from(s.durationPackages).where(eq(s.durationPackages.weeks, order.durationWeeks)).limit(1),
        db.select({ a: s.app.defaultMaxPauses, b: s.app.defaultMaxPauseDaysTotal, c: s.app.defaultMaxPauseStretchDays }).from(s.app).limit(1),
      ]);
      return { maxPauses: pkg?.maxPauses ?? defs?.a ?? null, maxPauseDaysTotal: pkg?.maxPauseDaysTotal ?? defs?.b ?? null, maxPauseStretchDays: pkg?.maxPauseStretchDays ?? defs?.c ?? null };
    },
  };
}
