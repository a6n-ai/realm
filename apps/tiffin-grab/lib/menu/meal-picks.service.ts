import { ValidationError } from "@foundry/commons";
import { createLogger } from "@foundry/commons/logger";
import { addDaysIso } from "@foundry/commons/util/dates";
import { and, asc, eq, gte, inArray, isNull, lte, ne, or, type SQL } from "drizzle-orm";
import { db, type Tx } from "@/db/client";
import { deliveries, deliveryDishPicks, dishCategories, dishes, menuItems, menuWeeks, orders, plans } from "@/db/schema";
import type { DraftDishPick } from "@/db/schema/orders";
import { templateFor } from "@/lib/catalog/food-category-ref";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { appTodayIso } from "@/lib/dates/today";
import { allowedDishIdsForMealSize } from "@/lib/menu/dish-eligibility";
import { splitMeals, type MealCount } from "@/lib/menu/split-meals";
import { weekStartFor } from "@/lib/menu/week";
import { lockOrder } from "@/lib/orders/order-lock";
import { isQuantityOrder } from "@/lib/orders/ordering";
import { getAppSettings } from "@/lib/wire/settings.d1";

type Order = typeof orders.$inferSelect;
type Delivery = typeof deliveries.$inferSelect;
type PickRow = typeof deliveryDishPicks.$inferSelect;
type Reader = Tx | typeof db;

export type MealState = "saved" | "calculated" | "no-menu" | "over";
export type DeliveryMeals = { deliveryId: bigint; units: number; state: MealState; meals: MealCount<bigint>[]; listed: bigint[] };
export type FillResult = "filled" | "valid" | "skipped" | "no-menu" | "over";
export type MealPickInput = { dishPublicId: string; quantity: number };

const log = createLogger("meal-picks");

const once = <K, V>(cache: Map<K, Promise<V>>, key: K, load: () => Promise<V>): Promise<V> => {
  const hit = cache.get(key) ?? load();
  cache.set(key, hit);
  return hit;
};

async function listWeek(foodCategory: string, weekStart: string, mealSizeId: bigint, tx: Reader): Promise<bigint[] | null> {
  const [week] = await tx.select({ id: menuWeeks.id }).from(menuWeeks)
    .where(and(eq(menuWeeks.weekStart, weekStart), eq(menuWeeks.foodCategory, foodCategory), eq(menuWeeks.status, "released")))
    .limit(1);
  if (!week) return null;
  const items = await tx.select({ dishId: menuItems.dishId }).from(menuItems)
    .innerJoin(dishCategories, eq(dishCategories.id, menuItems.categoryId))
    .where(eq(menuItems.menuWeekId, week.id))
    .orderBy(asc(dishCategories.sortOrder), asc(menuItems.position), asc(menuItems.dishId));
  const allowed = await allowedDishIdsForMealSize(mealSizeId);
  return [...new Set(items.map((i) => i.dishId))].filter((id) => allowed.has(id));
}

/**
 * The dishes of a delivery date's week an order may eat, in menu order; null when that week is not released.
 * One lister asks each question once, so deliveries sharing a week and meal size share the lookup.
 */
function dishLister(tx: Reader) {
  const categories = new Map<bigint, Promise<string | undefined>>();
  const lists = new Map<string, Promise<bigint[] | null>>();
  return async (who: { planId: bigint; mealSizeId: bigint }, deliveryDate: string): Promise<bigint[] | null> => {
    const foodCategory = await once(categories, who.planId, async () =>
      (await tx.select({ foodCategory: plans.foodCategory }).from(plans).where(eq(plans.id, who.planId)).limit(1))[0]?.foodCategory);
    if (!foodCategory) return null;
    const weekStart = weekStartFor(deliveryDate, await templateFor(foodCategory));
    return once(lists, `${foodCategory}:${weekStart}:${who.mealSizeId}`, () => listWeek(foodCategory, weekStart, who.mealSizeId, tx));
  };
}

const weekDishes = (order: Order, deliveryDate: string, tx: Reader) => dishLister(tx)(order, deliveryDate);

export async function eligibleDishes(order: Order, deliveryDate: string, tx: Reader = db): Promise<bigint[]> {
  return (await weekDishes(order, deliveryDate, tx)) ?? [];
}

const picksOf = (tx: Reader, deliveryId: bigint) => tx.select().from(deliveryDishPicks).where(eq(deliveryDishPicks.deliveryId, deliveryId));
const saved = (r: PickRow) => r.quantity + r.autoQuantity;
const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0);

const isDelivered = (d: Delivery) => d.optimoCompletionStatus === "success";
const isOpen = (d: Delivery, today: string) => d.status === "scheduled" && !isDelivered(d) && d.deliveryDate >= today;

async function loadDeliveryWithOrder(tx: Reader, deliveryId: bigint): Promise<{ delivery: Delivery; order: Order }> {
  const [row] = await tx.select({ delivery: deliveries, order: orders }).from(deliveries)
    .innerJoin(orders, eq(orders.id, deliveries.orderId)).where(eq(deliveries.id, deliveryId)).limit(1);
  if (!row) throw new ValidationError("Delivery not found");
  return row;
}

/** Saves the automatic counts of an open delivery past its cutoff. Safe to repeat. */
export async function fillDelivery(tx: Tx, deliveryId: bigint): Promise<FillResult> {
  const found = await loadDeliveryWithOrder(tx, deliveryId);
  await lockOrder(tx, found.order.id);
  // Read again under the lock: a fill that held it first has already written.
  const { delivery, order } = await loadDeliveryWithOrder(tx, deliveryId);
  const { timezone } = await getAppSettings();
  if (!isQuantityOrder(order) || !isOpen(delivery, appTodayIso(timezone)) || !isCutoffPassed(delivery.cutoffAt, Date.now())) return "skipped";
  const listed = await eligibleDishes(order, delivery.deliveryDate, tx);
  if (!listed.length) return "no-menu";
  const rows = await picksOf(tx, delivery.id);
  const kept = new Map(rows.filter((r) => listed.includes(r.dishId)).map((r) => [r.dishId, r]));
  const have = sum([...kept.values()].map(saved));
  if (have > delivery.tiffinUnits) return "over";
  const unlisted = rows.filter((r) => !listed.includes(r.dishId));
  if (have === delivery.tiffinUnits && !unlisted.length) return "valid";
  if (unlisted.length) await tx.delete(deliveryDishPicks).where(inArray(deliveryDishPicks.id, unlisted.map((r) => r.id)));
  // Counts already saved stay where they are; only the missing meals are spread.
  const split = splitMeals(delivery.tiffinUnits, listed, new Map([...kept].map(([id, r]) => [id, saved(r)])));
  for (const m of split) {
    if (!m.auto) continue;
    const row = kept.get(m.dishId);
    if (row) await tx.update(deliveryDishPicks).set({ autoQuantity: row.autoQuantity + m.auto, updatedAt: Date.now() }).where(eq(deliveryDishPicks.id, row.id));
    else await tx.insert(deliveryDishPicks).values({ deliveryId: delivery.id, dishId: m.dishId, autoQuantity: m.auto, organizationId: delivery.organizationId });
  }
  return "filled";
}

async function fillSafe(deliveryId: bigint): Promise<void> {
  try {
    await db.transaction((tx) => fillDelivery(tx, deliveryId));
  } catch (err) {
    log.error({ err, deliveryId: String(deliveryId) }, "fill meal counts failed");
  }
}

export async function dishNames(ids: bigint[]): Promise<Map<bigint, string>> {
  if (!ids.length) return new Map();
  const rows = await db.select({ id: dishes.id, name: dishes.name }).from(dishes).where(inArray(dishes.id, [...new Set(ids)]));
  return new Map(rows.map((d) => [d.id, d.name]));
}

/**
 * Dish counts as every screen shows them: saved after the cutoff, calculated before it.
 * Never call inside a transaction that holds this order's lock: a fill opens its own transaction and takes lockOrder, and would wait for the lock until it times out.
 */
export async function readMealCounts(deliveryIds: bigint[]): Promise<Map<bigint, DeliveryMeals>> {
  const out = new Map<bigint, DeliveryMeals>();
  if (!deliveryIds.length) return out;
  const found = await db.select({ delivery: deliveries, order: orders }).from(deliveries)
    .innerJoin(orders, eq(orders.id, deliveries.orderId)).where(inArray(deliveries.id, deliveryIds));
  const all = await db.select().from(deliveryDishPicks).where(inArray(deliveryDishPicks.deliveryId, deliveryIds));
  const { timezone } = await getAppSettings();
  const today = appTodayIso(timezone);
  const lister = dishLister(db);
  for (const { delivery, order } of found) {
    const listed = (await lister(order, delivery.deliveryDate)) ?? [];
    const past = isCutoffPassed(delivery.cutoffAt, Date.now());
    let rows = all.filter((r) => r.deliveryId === delivery.id);
    const complete = () => sum(rows.map(saved)) === delivery.tiffinUnits && rows.every((r) => !saved(r) || listed.includes(r.dishId));
    if (past && isOpen(delivery, today) && listed.length && !complete()) {
      await fillSafe(delivery.id);
      rows = await picksOf(db, delivery.id);
    }
    const stored = () => {
      const rank = (id: bigint) => (listed.indexOf(id) + 1 || listed.length + 1);
      return rows.filter((r) => saved(r) > 0).sort((a, b) => rank(a.dishId) - rank(b.dishId)).map((r) => ({ dishId: r.dishId, chosen: r.quantity, auto: r.autoQuantity }));
    };
    const calculated = () => splitMeals(delivery.tiffinUnits, listed, new Map(rows.map((r) => [r.dishId, r.quantity])));
    const result = (state: MealState, meals: MealCount<bigint>[]) => out.set(delivery.id, { deliveryId: delivery.id, units: delivery.tiffinUnits, state, meals, listed });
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

/** A customer saves before the cutoff; after it only staff, who must account for every meal. The caller holds the permission check. */
export async function saveMeals(deliveryPublicId: string, picks: MealPickInput[], actor: { id: bigint | null; staffAfterCutoff: boolean }): Promise<void> {
  if (!picks.every((p) => Number.isInteger(p.quantity) && p.quantity >= 0)) throw new ValidationError("Meals must be whole numbers");
  if (new Set(picks.map((p) => p.dishPublicId)).size !== picks.length) throw new ValidationError("Each dish can be listed once");
  await db.transaction(async (tx) => {
    const [target] = await tx.select({ id: deliveries.id, orderId: deliveries.orderId }).from(deliveries).where(eq(deliveries.publicId, deliveryPublicId)).limit(1);
    if (!target) throw new ValidationError("Delivery not found");
    await lockOrder(tx, target.orderId);
    const { delivery, order } = await loadDeliveryWithOrder(tx, target.id);
    if (!isQuantityOrder(order)) throw new ValidationError("This order doesn't choose meals by dish");
    if (isDelivered(delivery)) throw new ValidationError("This delivery is already delivered");
    if (delivery.status !== "scheduled") throw new ValidationError("This delivery isn't going out");
    const past = isCutoffPassed(delivery.cutoffAt, Date.now());
    if (past && !actor.staffAfterCutoff) throw new ValidationError("This delivery is locked — its cutoff has passed");
    const listed = await eligibleDishes(order, delivery.deliveryDate, tx);
    if (!listed.length) throw new ValidationError("This week's menu isn't released yet");
    const known = picks.length ? await tx.select({ id: dishes.id, publicId: dishes.publicId }).from(dishes).where(inArray(dishes.publicId, picks.map((p) => p.dishPublicId))) : [];
    const idOf = new Map(known.map((d) => [d.publicId, d.id]));
    const wanted = new Map<bigint, number>();
    for (const p of picks) {
      const dishId = idOf.get(p.dishPublicId);
      // A dish that left the menu can still be sent at 0, so its saved meals can be cleared.
      if (dishId === undefined || (!listed.includes(dishId) && p.quantity > 0)) throw new ValidationError("That dish isn't on this delivery's menu");
      wanted.set(dishId, p.quantity);
    }
    const total = sum([...wanted.values()]);
    if (past ? total !== delivery.tiffinUnits : total > delivery.tiffinUnits) {
      throw new ValidationError(past ? `Account for all ${delivery.tiffinUnits} meals` : `This delivery holds ${delivery.tiffinUnits} meals`);
    }
    const now = Date.now();
    const rows = await picksOf(tx, delivery.id);
    // A row left out is kept at 0, so a holiday undo can still tell the customer changed it.
    for (const r of rows) {
      await tx.update(deliveryDishPicks).set({ quantity: wanted.get(r.dishId) ?? 0, autoQuantity: 0, updatedAt: now, updatedBy: actor.id }).where(eq(deliveryDishPicks.id, r.id));
      wanted.delete(r.dishId);
    }
    const added = [...wanted].filter(([, q]) => q > 0);
    if (added.length) {
      await tx.insert(deliveryDishPicks).values(added.map(([dishId, quantity]) => ({ deliveryId: delivery.id, dishId, quantity, organizationId: delivery.organizationId, createdBy: actor.id, updatedBy: actor.id })));
    }
  });
}

/** Choices follow a moved delivery: those on the arrival week's menu are added to the target, all of them if it isn't released. */
export async function carryPicks(tx: Tx, fromId: bigint, toId: bigint, arrivalDate: string, opts: { keepSource?: boolean } = {}): Promise<void> {
  const { order } = await loadDeliveryWithOrder(tx, fromId);
  const listed = await weekDishes(order, arrivalDate, tx);
  const target = new Map((await picksOf(tx, toId)).map((r) => [r.dishId, r]));
  const now = Date.now();
  if (target.size) await tx.update(deliveryDishPicks).set({ autoQuantity: 0, updatedAt: now }).where(eq(deliveryDishPicks.deliveryId, toId));
  for (const r of await picksOf(tx, fromId)) {
    if (!r.quantity || (listed && !listed.includes(r.dishId))) continue;
    const into = target.get(r.dishId);
    const copied = opts.keepSource ? (into?.copiedQuantity ?? 0) + r.quantity : (into?.copiedQuantity ?? null);
    if (into) await tx.update(deliveryDishPicks).set({ quantity: into.quantity + r.quantity, copiedQuantity: copied, updatedAt: now }).where(eq(deliveryDishPicks.id, into.id));
    else await tx.insert(deliveryDishPicks).values({ deliveryId: toId, dishId: r.dishId, quantity: r.quantity, copiedQuantity: copied, organizationId: r.organizationId });
  }
  if (!opts.keepSource) await tx.delete(deliveryDishPicks).where(eq(deliveryDishPicks.deliveryId, fromId));
}

/** A delivery that changes date keeps the choices on the new week's menu; automatic counts are worked out again. */
export async function retargetPicks(tx: Tx, deliveryId: bigint, arrivalDate: string): Promise<void> {
  const { order } = await loadDeliveryWithOrder(tx, deliveryId);
  const listed = await weekDishes(order, arrivalDate, tx);
  const gone = listed ? (await picksOf(tx, deliveryId)).filter((r) => !listed.includes(r.dishId)).map((r) => r.id) : [];
  if (gone.length) await tx.delete(deliveryDishPicks).where(inArray(deliveryDishPicks.id, gone));
  await tx.update(deliveryDishPicks).set({ autoQuantity: 0, updatedAt: Date.now() }).where(eq(deliveryDishPicks.deliveryId, deliveryId));
}

const MAX_DRAFT_ENTRIES = 200;

/**
 * Checks what a customer chose at checkout, before the order exists. The input is untrusted: a malformed shape is refused,
 * duplicates are added up, dishes not on that delivery's released week (or unknown) are dropped, and no delivery may
 * hold more meals than it carries. `null` when nothing is left.
 */
export async function cleanDraftPicks(
  input: unknown,
  who: { planId: bigint; mealSizeId: bigint },
  planned: { date: string; units: number }[],
): Promise<DraftDishPick[] | null> {
  if (input === undefined || (Array.isArray(input) && input.length === 0)) return null;
  const invalid = () => new ValidationError("Invalid dish choices");
  if (!Array.isArray(input) || input.length > MAX_DRAFT_ENTRIES) throw invalid();
  const summed = new Map<string, DraftDishPick>();
  for (const entry of input as unknown[]) {
    if (typeof entry !== "object" || entry === null) throw invalid();
    const { delivery, dishId, quantity } = entry as Record<string, unknown>;
    if (!Number.isInteger(delivery) || (delivery as number) < 0 || (delivery as number) >= planned.length) throw invalid();
    if (typeof dishId !== "string" || dishId.length === 0 || dishId.length > 64) throw invalid();
    if (!Number.isInteger(quantity) || (quantity as number) < 0) throw invalid();
    if (quantity === 0) continue;
    const key = `${delivery}:${dishId}`;
    const hit = summed.get(key);
    if (hit) hit.quantity += quantity as number;
    else summed.set(key, { delivery: delivery as number, dishId, quantity: quantity as number });
  }
  const picks = [...summed.values()];
  if (!picks.length) return null;
  const known = await db.select({ id: dishes.id, publicId: dishes.publicId }).from(dishes).where(inArray(dishes.publicId, [...new Set(picks.map((p) => p.dishId))]));
  const idOf = new Map(known.map((d) => [d.publicId, d.id]));
  const lister = dishLister(db);
  const listedFor = new Map<number, bigint[]>();
  for (const index of new Set(picks.map((p) => p.delivery))) listedFor.set(index, (await lister(who, planned[index]!.date)) ?? []);
  const kept = picks.filter((p) => {
    const dishId = idOf.get(p.dishId);
    return dishId !== undefined && listedFor.get(p.delivery)!.includes(dishId);
  });
  for (const [index, delivery] of planned.entries()) {
    if (sum(kept.filter((p) => p.delivery === index).map((p) => p.quantity)) > delivery.units) throw new ValidationError("Too many meals chosen for one delivery");
  }
  return kept.length ? kept : null;
}

/** Moves the choices made at checkout onto the new deliveries, first to first, and clears the held copy. */
export async function applyDraftPicks(tx: Tx, order: Order, created: { id: bigint; deliveryDate: string; tiffinUnits: number; organizationId: string | null }[]): Promise<void> {
  const draft = order.draftDishPicks;
  if (!draft?.length) return;
  const rows = [...created].sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate));
  const known = await tx.select({ id: dishes.id, publicId: dishes.publicId }).from(dishes).where(inArray(dishes.publicId, draft.map((p) => p.dishId)));
  const idOf = new Map(known.map((d) => [d.publicId, d.id]));
  const lister = dishLister(tx);
  for (const [index, delivery] of rows.entries()) {
    const mine = draft.filter((x) => x.delivery === index);
    if (!mine.length) continue;
    const listed = (await lister(order, delivery.deliveryDate)) ?? [];
    // One row per dish: a dish listed twice is added up, since a duplicate row would roll back the activation.
    const wanted = new Map<bigint, number>();
    let room = delivery.tiffinUnits;
    for (const p of mine) {
      const dishId = idOf.get(p.dishId);
      if (dishId === undefined || !listed.includes(dishId)) continue;
      const quantity = Math.min(room, Math.max(0, Math.trunc(p.quantity) || 0));
      if (!quantity) continue;
      room -= quantity;
      wanted.set(dishId, (wanted.get(dishId) ?? 0) + quantity);
    }
    if (wanted.size) {
      await tx.insert(deliveryDishPicks).values([...wanted].map(([dishId, quantity]) => ({ deliveryId: delivery.id, dishId, quantity, organizationId: delivery.organizationId })));
    }
  }
  await tx.update(orders).set({ draftDishPicks: null }).where(eq(orders.id, order.id));
}

/** A meal delivery that can still change: scheduled, not delivered, today or later. The one definition the amend, the fill job and the unfixable list share. */
export function openQuantityDeliveryWhere(today: string): SQL {
  return and(
    eq(orders.ordering, "quantity"), eq(deliveries.status, "scheduled"),
    or(isNull(deliveries.optimoCompletionStatus), ne(deliveries.optimoCompletionStatus, "success")),
    gte(deliveries.deliveryDate, today),
  )!;
}

/** Meal deliveries of a menu week that can still change: scheduled, not delivered, today or later. Null when the week is gone. Wrapped, since awaiting a bare query would run it. */
async function openWeekDeliveries(tx: Reader, menuWeekId: bigint) {
  const [week] = await tx.select({ weekStart: menuWeeks.weekStart, foodCategory: menuWeeks.foodCategory }).from(menuWeeks).where(eq(menuWeeks.id, menuWeekId)).limit(1);
  if (!week) return null;
  const { timezone } = await getAppSettings();
  const today = appTodayIso(timezone);
  const open = and(
    openQuantityDeliveryWhere(today), eq(plans.foodCategory, week.foodCategory),
    gte(deliveries.deliveryDate, week.weekStart), lte(deliveries.deliveryDate, addDaysIso(week.weekStart, 6)),
  );
  return {
    ids: tx.select({ id: deliveries.id }).from(deliveries)
      .innerJoin(orders, eq(orders.id, deliveries.orderId))
      .innerJoin(plans, eq(plans.id, orders.planId))
      .where(open),
    orderIds: () => tx.selectDistinct({ id: deliveries.orderId }).from(deliveries)
      .innerJoin(orders, eq(orders.id, deliveries.orderId))
      .innerJoin(plans, eq(plans.id, orders.planId))
      .where(open)
      .orderBy(asc(deliveries.orderId)),
  };
}

/** After a released week drops dishes: their choices go from deliveries that can still change. */
export async function clearRemovedDishes(tx: Tx, menuWeekId: bigint, dishIds: bigint[]): Promise<void> {
  if (!dishIds.length) return;
  const open = await openWeekDeliveries(tx, menuWeekId);
  if (!open) return;
  // Every order with an open delivery, not only those holding the dish: a save that read the old menu has not committed its row yet.
  // Ascending, so two amends that share orders cannot deadlock.
  for (const { id } of await open.orderIds()) await lockOrder(tx, id);
  await tx.delete(deliveryDishPicks).where(and(inArray(deliveryDishPicks.dishId, dishIds), inArray(deliveryDishPicks.deliveryId, open.ids)));
}

export type RemovedDishImpact = { rows: number; meals: number; affectedOrders: number; deliveryDates: string[]; pastCutoff: number };

/** What `clearRemovedDishes` would take away, for the amend preview. Reads only: it never fills a delivery. */
export async function removedDishImpact(menuWeekId: bigint, dishIds: bigint[], tx: Reader = db): Promise<RemovedDishImpact> {
  const open = dishIds.length ? await openWeekDeliveries(tx, menuWeekId) : null;
  const found = open
    ? (await tx.select({ delivery: deliveries, pick: deliveryDishPicks }).from(deliveryDishPicks)
        .innerJoin(deliveries, eq(deliveries.id, deliveryDishPicks.deliveryId))
        .where(and(inArray(deliveryDishPicks.dishId, dishIds), inArray(deliveryDishPicks.deliveryId, open.ids))))
        // A row kept at 0 takes no meal away.
        .filter((r) => saved(r.pick) > 0)
    : [];
  const now = Date.now();
  return {
    rows: found.length,
    meals: sum(found.map((r) => saved(r.pick))),
    affectedOrders: new Set(found.map((r) => r.delivery.orderId)).size,
    deliveryDates: [...new Set(found.map((r) => r.delivery.deliveryDate))].sort(),
    pastCutoff: new Set(found.filter((r) => isCutoffPassed(r.delivery.cutoffAt, now)).map((r) => r.delivery.id)).size,
  };
}
