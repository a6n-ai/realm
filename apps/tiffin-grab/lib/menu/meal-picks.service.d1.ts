// D1 sibling of meal-picks.service.ts. The writers (fill, save, clear removed dishes, carry/retarget on a move, checkout draft picks) are
// the calendar core's guarded batches: lib/deliveries/calendar/{picks,moves,materialize}.ts and lib/menu/draft-picks-core.ts. This file is the
// service-named entry point: it adds the required actor to the entry points a user reaches, and ports the readers the core does not own.
// removedDishImpact lives in menu.d1.ts.
import { ValidationError } from "@foundry/commons";
import { and, eq, gte, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { appTodayIso } from "@/lib/dates/today";
import type { CalendarDeps } from "@/lib/deliveries/calendar/deps";
import { fillDelivery, saveMeals as saveMealsOnCalendar, type MealPickInput } from "@/lib/deliveries/calendar/picks";
import { chunks } from "@/lib/menu/batch.d1";
import { splitMeals, type MealCount } from "@/lib/menu/split-meals";
import { orgScope, type Visible } from "@/lib/tenant/org-scope.d1";

export { clearRemovedDishes, fillDelivery, type FillResult, type MealPickInput } from "@/lib/deliveries/calendar/picks";

export type MealState = "saved" | "calculated" | "no-menu" | "over";
export type DeliveryMeals = { deliveryId: string; units: number; state: MealState; meals: MealCount<string>[]; listed: string[] };

/**
 * Who is asking, resolved by the caller. A customer reaches only their own orders; staff only the organizations in `visible`.
 * A delivery outside that reads as not found. `canWrite` (staff): may save a delivery after its cutoff.
 */
export type PickActor =
  | { kind: "customer"; userId: string }
  | { kind: "staff"; userId: string; visible: Visible; canWrite: boolean };

export const actorOrderScope = (a: PickActor): SQL =>
  a.kind === "customer" ? eq(s.orders.userId, a.userId) : (orgScope(s.orders.organizationId, a.visible) ?? sql`1 = 1`);

const saved = (r: { quantity: number; autoQuantity: number }) => r.quantity + r.autoQuantity;
const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0);

type DeliveryRow = typeof s.deliveries.$inferSelect;
const isOpen = (d: DeliveryRow, today: string) => d.status === "scheduled" && d.optimoCompletionStatus !== "success" && d.deliveryDate >= today;

/** A meal delivery that can still change: scheduled, not delivered, today or later. The one definition the fill job and the unfixable list share. */
export function openQuantityDeliveryWhere(today: string): SQL {
  return and(
    eq(s.orders.ordering, "quantity"), eq(s.deliveries.status, "scheduled"),
    or(isNull(s.deliveries.optimoCompletionStatus), ne(s.deliveries.optimoCompletionStatus, "success")),
    gte(s.deliveries.deliveryDate, today),
  )!;
}

/** Fails closed with one generic error: a delivery the actor cannot reach is not named. */
export async function assertDeliveryAccess(db: Db, actor: PickActor, deliveryId: string): Promise<{ orderId: string }> {
  const [row] = await db.select({ orderId: s.deliveries.orderId }).from(s.deliveries)
    .innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId))
    .where(and(eq(s.deliveries.id, deliveryId), actorOrderScope(actor))).limit(1);
  if (!row) throw new ValidationError("Delivery not found");
  return row;
}

/** The dishes of a delivery date's week an order may eat, in menu order; [] when that week is not released. */
export async function eligibleDishes(deps: CalendarDeps, order: Parameters<CalendarDeps["moveEnv"]>[0], deliveryDate: string): Promise<string[]> {
  return (await (await deps.moveEnv(order)).listedDishes(deliveryDate)) ?? [];
}

export async function dishNames(db: Db, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const part of chunks([...new Set(ids)])) {
    for (const d of await db.select({ id: s.dishes.id, name: s.dishes.name }).from(s.dishes).where(inArray(s.dishes.id, part))) out.set(d.id, d.name);
  }
  return out;
}

/**
 * A customer saves before the cutoff; after it only staff with `canWrite`, who must account for every meal. The delivery must belong to
 * the actor. One locked, guarded batch (the calendar core's).
 */
export async function saveMeals(db: Db, deps: CalendarDeps, actor: PickActor, deliveryId: string, picks: MealPickInput[], now = Date.now()): Promise<void> {
  await assertDeliveryAccess(db, actor, deliveryId);
  await saveMealsOnCalendar(db, deliveryId, picks, { id: actor.userId, staffAfterCutoff: actor.kind === "staff" && actor.canWrite }, deps, now);
}

/**
 * Dish counts as every screen shows them: saved after the cutoff, calculated before it. Deliveries the actor cannot reach are left out.
 * A delivery past its cutoff with incomplete counts is filled first (its own lease); a failed fill is reported to `onError` and the
 * counts are shown as calculated. Never call it while holding this order's lease.
 */
export async function readMealCounts(db: Db, deps: CalendarDeps, actor: PickActor, deliveryIds: string[], now = Date.now(), onError?: (err: unknown, deliveryId: string) => void): Promise<Map<string, DeliveryMeals>> {
  const out = new Map<string, DeliveryMeals>();
  const found: { delivery: DeliveryRow; order: typeof s.orders.$inferSelect }[] = [];
  for (const part of chunks([...new Set(deliveryIds)])) {
    found.push(...await db.select({ delivery: s.deliveries, order: s.orders }).from(s.deliveries)
      .innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId)).where(and(inArray(s.deliveries.id, part), actorOrderScope(actor))));
  }
  const picksOf = async (ids: string[]) => {
    const rows: (typeof s.deliveryDishPicks.$inferSelect)[] = [];
    for (const part of chunks(ids)) rows.push(...await db.select().from(s.deliveryDishPicks).where(inArray(s.deliveryDishPicks.deliveryId, part)));
    return rows;
  };
  const all = await picksOf(found.map((f) => f.delivery.id));
  const zones = new Map<string, Promise<string>>();
  const lists = new Map<string, Promise<string[]>>();
  for (const { delivery, order } of found) {
    const zone = await (zones.get(order.planId) ?? zones.set(order.planId, deps.settings(order).then((c) => c.timezone)).get(order.planId)!);
    const today = appTodayIso(zone, now);
    const key = `${order.planId}:${order.mealSizeId}:${delivery.deliveryDate}`;
    const listed = await (lists.get(key) ?? lists.set(key, eligibleDishes(deps, order, delivery.deliveryDate)).get(key)!);
    const past = isCutoffPassed(delivery.cutoffAt, now);
    let rows = all.filter((r) => r.deliveryId === delivery.id);
    const complete = () => sum(rows.map(saved)) === delivery.tiffinUnits && rows.every((r) => !saved(r) || listed.includes(r.dishId));
    if (past && isOpen(delivery, today) && listed.length && !complete()) {
      try {
        await fillDelivery(db, delivery.id, deps, now);
      } catch (err) {
        onError?.(err, delivery.id);
      }
      rows = await picksOf([delivery.id]);
    }
    const stored = () => {
      const rank = (id: string) => (listed.indexOf(id) + 1 || listed.length + 1);
      return rows.filter((r) => saved(r) > 0).sort((a, b) => rank(a.dishId) - rank(b.dishId)).map((r) => ({ dishId: r.dishId, chosen: r.quantity, auto: r.autoQuantity }));
    };
    const calculated = () => splitMeals(delivery.tiffinUnits, listed, new Map(rows.map((r) => [r.dishId, r.quantity])));
    const result = (state: MealState, meals: MealCount<string>[]) => out.set(delivery.id, { deliveryId: delivery.id, units: delivery.tiffinUnits, state, meals, listed });
    if (!listed.length) result("no-menu", stored());
    else if (past && sum(rows.map(saved)) > delivery.tiffinUnits) result("over", stored());
    else if (past && (complete() || (!isOpen(delivery, today) && rows.some((r) => saved(r) > 0)))) result("saved", stored());
    else {
      const meals = calculated();
      result(sum(meals.map((m) => m.chosen)) > delivery.tiffinUnits ? "over" : "calculated", meals);
    }
  }
  return out;
}
