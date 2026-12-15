import { parseIsoDateUtc, weekdayKey } from "@foundry/commons";
import { addDaysIso } from "@foundry/commons/util/dates";
import { asc, eq, inArray } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { fullDayName } from "@/lib/deliveries/schedule/coverage";
import { thisWeekStartIso, type DeliveryDate } from "@/lib/deliveries/schedule/delivery-dates";
import type { DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { chunks } from "@/lib/menu/batch.d1";
import { forPlan } from "@/lib/menu/dish-categories.d1";
import { allowedDishIdsForMealSize } from "@/lib/menu/dish-eligibility.d1";
import { isContainerCategory } from "@/lib/menu/format-tu";
import type { GridCell, GridDish } from "@/lib/menu/grid-types";
import { getReleasedWeek, weekWithItems } from "@/lib/menu/menu.d1";
import { resolveDeliveryMealsForWeek, resolvedMealsWeekKey, sideChoicesForWeek, type RowPlansD1 } from "@/lib/menu/resolve-delivery-meal.d1";
import { itemsForRow, rowDietLabel, type RowPlans } from "@/lib/menu/row-plans";
import { rowPlansForOrder } from "@/lib/menu/selections.service.d1";
import type { SwapRow } from "@/lib/menu/swap-rules";
import { carryingTrips } from "@/lib/menu/trip-lookup.d1";
import { weekStartFor } from "@/lib/menu/week";

export type WeekDateView = DeliveryDate & { lockMs: number; locked: boolean; carriedBy?: string | null; lockNote?: string | null };

export type MealOrder = {
  id: string;
  publicId?: string;
  planId: string;
  mealSizeId: string;
  persons: number;
  categoryCounts: Record<string, number>;
  mealSlots: string[];
  startDate: string;
  durationWeeks: number;
};

export type MealsGridResult =
  | { empty: "no-week" | "no-dates" }
  | {
      empty: null;
      releasedWeek: typeof s.menuWeeks.$inferSelect & { publicId: string };
      weekDatesView: WeekDateView[];
      grid: GridCell[];
      menu: Record<string, Record<string, GridDish[]>>;
      categories: { key: string; label: string; selectable: boolean; sortOrder: number }[];
      persons: number;
    };

export async function buildMealsGrid(
  db: Db,
  order: MealOrder,
  settings: { timezone: string; cutoffHour: number },
  /** First day of the menu week to build; default is the current (or order-start) week. */
  forWeekStart?: string,
  /** Saved swaps to build the grid without (Edit meal previewing their removal). */
  omitSwapPublicIds: string[] = [],
  now = Date.now(),
): Promise<MealsGridResult> {
  const { timezone } = settings;

  const [planRow] = await db
    .select({ id: s.plans.id, planType: s.plans.planType, foodCategory: s.plans.foodCategory })
    .from(s.plans)
    .where(eq(s.plans.id, order.planId))
    .limit(1);
  if (!planRow) throw new Error(`buildMealsGrid: order ${order.publicId ?? order.id} references a plan that no longer exists (planId=${order.planId})`);

  const [planDishIds, rowPlans] = await Promise.all([
    allowedDishIdsForMealSize(db, order.mealSizeId),
    rowPlansForOrder(db, order),
  ]);
  const planKeys = rowPlans ? new Map((await db.select({ id: s.plans.id, key: s.plans.key }).from(s.plans)).map((p) => [p.id, p.key])) : null;

  const thisMonday = thisWeekStartIso(now, timezone, planRow.planType);
  const orderStartMonday = weekStartFor(order.startDate, planRow.planType);
  const targetMonday = forWeekStart ?? (orderStartMonday > thisMonday ? orderStartMonday : thisMonday);
  const releasedRef = await getReleasedWeek(db, targetMonday, planRow.foodCategory);
  if (!releasedRef) return { empty: "no-week" };

  const [releasedWeek] = await db.select().from(s.menuWeeks).where(eq(s.menuWeeks.id, releasedRef.id)).limit(1);
  if (!releasedWeek) return { empty: "no-week" };

  const weekStart = releasedWeek.weekStart;
  const weekEnd = addDaysIso(weekStart, 6);
  const carrying = await carryingTrips(db, order.id, weekStart, weekEnd);
  const rows = [...carrying.entries()].sort(([a], [b]) => (a < b ? -1 : 1));
  if (rows.length === 0) return { empty: "no-dates" };

  const { items: allItems } = await weekWithItems(db, releasedWeek.id);
  const rowPlansByDay = new Map<DayOfWeek, RowPlansD1 | null>();
  const swapsByDay = new Map<DayOfWeek, SwapRow[]>();
  const allDishIds = [...new Set(allItems.map((i) => i.dishId))];

  const [categories, weekResolved, dishRows, sideChoices] = await Promise.all([
    forPlan(db, planRow.id),
    resolveDeliveryMealsForWeek(db, order, releasedWeek, order.persons, omitSwapPublicIds, rowPlansByDay, swapsByDay),
    Promise.all(
      chunks(allDishIds).map((c) =>
        db.select({ id: s.dishes.id, name: s.dishes.name, image: s.dishes.image, planId: s.dishes.planId }).from(s.dishes).where(inArray(s.dishes.id, c)).orderBy(asc(s.dishes.name)),
      ),
    ).then((r) => r.flat()),
    sideChoicesForWeek(db, order, releasedWeek.id, (day) => swapsByDay.get(day) ?? []),
  ]);

  const dishMap = new Map<string, GridDish>(
    dishRows.map((d) => [
      d.id,
      { id: d.id, name: d.name, image: d.image ?? null, ruleId: d.id, planId: d.planId },
    ]),
  );

  const weekDatesView: WeekDateView[] = rows.map(([dateIso, trip]) => {
    const carried = trip.deliveryDate !== dateIso;
    return {
      dateIso,
      dayOfWeek: weekdayKey(parseIsoDateUtc(dateIso)) as DayOfWeek,
      weekStartIso: weekStart,
      lockMs: trip.cutoffAt,
      locked: isCutoffPassed(trip.cutoffAt, now),
      carriedBy: carried ? trip.deliveryDate : null,
      lockNote: carried ? `Locks with ${fullDayName(trip.deliveryDate)}'s delivery` : null,
    };
  });

  const grid: GridCell[] = [];
  const menu: Record<string, Record<string, GridDish[]>> = {};
  for (const { dateIso, dayOfWeek: day, locked, lockNote } of weekDatesView) {
    const dayItems = allItems.filter((i) => i.dayOfWeek === day);
    const dayRowPlans = rowPlansByDay.has(day) ? rowPlansByDay.get(day)! : rowPlans;
    menu[dateIso] = {};
    for (const cat of categories) {
      const slot = cat.key;
      menu[dateIso]![slot] = dayItems
        .filter((i) => i.slot === slot && planDishIds.has(i.dishId))
        .map((i) => dishMap.get(i.dishId))
        .filter((d): d is GridDish => !!d);

      const repResolved = weekResolved.get(resolvedMealsWeekKey(day, 1))?.find((r) => r.category === slot);
      if (!repResolved) continue;

      const slotItems = dayItems.filter((i) => i.slot === slot && planDishIds.has(i.dishId));
      const slotDishes = slotItems.map((i) => dishMap.get(i.dishId)).filter((d): d is GridDish => !!d);
      const daySlotDishes = dayItems.filter((i) => i.slot === slot).map((i) => dishMap.get(i.dishId)).filter((d): d is GridDish => !!d);
      const rowDishes = (pickIndex: number) =>
        dayRowPlans?.get(slot)?.[pickIndex - 1]
          ? itemsForRow(daySlotDishes, dayRowPlans as unknown as RowPlans | null, slot, pickIndex, slotDishes.length ? slotDishes : daySlotDishes)
          : slotDishes;

      for (let p = 1; p <= order.persons; p++) {
        const resolved = weekResolved.get(resolvedMealsWeekKey(day, p))?.find((r) => r.category === slot);
        if (!cat.selectable) {
          if (isContainerCategory(cat)) {
            for (let pickIndex = 1; pickIndex <= repResolved.quantity; pickIndex++) {
              const pick = resolved?.picks[pickIndex - 1];
              const pickDish = pick ? dishMap.get(pick.dishId) : undefined;
              grid.push({
                day,
                dateIso,
                slot,
                personIndex: p,
                pickIndex,
                selectable: false,
                quantity: 1,
                selectedDishId: pick?.dishPublicId ?? null,
                isDefaulted: pick?.isDefaulted ?? false,
                dishes: pickDish ? [pickDish] : [],
                locked,
                lockNote,
              });
            }
          } else {
            const pick = resolved?.picks[0];
            const pickDish = pick ? dishMap.get(pick.dishId) : undefined;
            grid.push({
              day,
              dateIso,
              slot,
              personIndex: p,
              pickIndex: 1,
              selectable: false,
              quantity: repResolved.quantity,
              selectedDishId: pick?.dishPublicId ?? null,
              isDefaulted: pick?.isDefaulted ?? false,
              dishes: pickDish ? [pickDish] : [],
              locked,
              lockNote,
            });
          }
          continue;
        }
        for (let pickIndex = 1; pickIndex <= repResolved.quantity; pickIndex++) {
          const pick = resolved?.picks[pickIndex - 1];
          const sides = (sideChoices?.(day, slot, pickIndex) ?? [])
            .map((i): GridDish => dishMap.get(i.dishId) ?? { id: i.publicId, name: i.name, image: null, ruleId: i.dishId, planId: i.planId });
          grid.push({
            day,
            dateIso,
            slot,
            personIndex: p,
            pickIndex,
            selectable: true,
            quantity: 1,
            selectedDishId: pick?.dishPublicId ?? null,
            isDefaulted: pick?.isDefaulted ?? false,
            dishes: [...sides, ...rowDishes(pickIndex)],
            locked,
            lockNote,
            ...(planKeys && { diet: rowDietLabel(dayRowPlans as unknown as RowPlans | null, planKeys as unknown as Map<bigint, string>, slot, pickIndex, daySlotDishes) }),
          });
        }
      }
    }
  }
  return { empty: null, releasedWeek: { ...releasedWeek, publicId: releasedWeek.id }, weekDatesView, grid, menu, categories, persons: order.persons };
}
