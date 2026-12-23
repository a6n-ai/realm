import { ValidationError } from "@foundry/commons";
import { addDaysIso } from "@foundry/commons/util/dates";
import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { appTodayIso } from "@/lib/dates/today";
import { splitMeals } from "@/lib/menu/split-meals";
import { withOrderLock } from "@/lib/orders/order-lock.d1";
import { isQuantityOrder } from "@/lib/orders/ordering";
import { Calendar, type DeliveryRow, type PickRow } from "./calendar";
import type { CalendarDeps } from "./deps";

export type FillResult = "filled" | "valid" | "skipped" | "no-menu" | "over";
export type MealPickInput = { dishId: string; quantity: number };

const saved = (r: Pick<PickRow, "quantity" | "autoQuantity">) => r.quantity + r.autoQuantity;
const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0);
const isDelivered = (d: DeliveryRow) => d.optimoCompletionStatus === "success";
const isOpen = (d: DeliveryRow, today: string) => d.status === "scheduled" && !isDelivered(d) && d.deliveryDate >= today;

async function orderOf(db: Db, deliveryId: string): Promise<string> {
  const [pre] = await db.all<{ order_id: string }>(sql`SELECT order_id FROM deliveries WHERE id = ${deliveryId}`);
  if (!pre) throw new ValidationError("Delivery not found");
  return pre.order_id;
}

/**
 * Saves the automatic counts of an open meal delivery past its cutoff. Safe to repeat: a second run finds the counts complete. Never call it
 * from inside this order's lock (it takes the lock itself, and the lease is not re-entrant).
 */
export async function fillDelivery(db: Db, deliveryId: string, deps: CalendarDeps, now = Date.now()): Promise<FillResult> {
  const orderId = await orderOf(db, deliveryId);
  return withOrderLock(orderId, async (still) => {
    // Read under the lock: a fill that held it first has already written.
    const cal = await Calendar.load(db, orderId, now);
    const delivery = cal?.get(deliveryId);
    if (!cal || !delivery) throw new ValidationError("Delivery not found");
    const order = cal.order;
    const today = appTodayIso((await deps.settings(order)).timezone, now);
    if (!isQuantityOrder(order) || !isOpen(delivery, today) || !isCutoffPassed(delivery.cutoffAt, now)) return "skipped";
    const listed = (await (await deps.moveEnv(order)).listedDishes(delivery.deliveryDate)) ?? [];
    if (!listed.length) return "no-menu";
    const rows = cal.picksOf(delivery.id);
    const kept = new Map(rows.filter((r) => listed.includes(r.dishId)).map((r) => [r.dishId, r]));
    const have = sum([...kept.values()].map(saved));
    if (have > delivery.tiffinUnits) return "over";
    const unlisted = rows.filter((r) => !listed.includes(r.dishId));
    if (have === delivery.tiffinUnits && !unlisted.length) return "valid";
    if (unlisted.length) cal.deletePicks(delivery.id, unlisted.map((r) => r.id));
    // Counts already saved stay where they are; only the missing meals are spread.
    for (const m of splitMeals(delivery.tiffinUnits, listed, new Map([...kept].map(([id, r]) => [id, saved(r)])))) {
      if (!m.auto) continue;
      const row = kept.get(m.dishId);
      if (row) cal.updatePick(row.id, { autoQuantity: row.autoQuantity + m.auto });
      else cal.insertPick(delivery.id, { dishId: m.dishId, autoQuantity: m.auto, quantity: 0, organizationId: delivery.organizationId });
    }
    await cal.commit(still);
    return "filled";
  });
}

/** A customer saves before the cutoff; after it only staff, who must account for every meal. The caller holds the permission check. */
export async function saveMeals(db: Db, deliveryId: string, picks: MealPickInput[], actor: { id: string | null; staffAfterCutoff: boolean }, deps: CalendarDeps, now = Date.now()): Promise<void> {
  if (!picks.every((p) => Number.isInteger(p.quantity) && p.quantity >= 0)) throw new ValidationError("Meals must be whole numbers");
  if (new Set(picks.map((p) => p.dishId)).size !== picks.length) throw new ValidationError("Each dish can be listed once");
  const orderId = await orderOf(db, deliveryId);
  await withOrderLock(orderId, async (still) => {
    const cal = await Calendar.load(db, orderId, now);
    const delivery = cal?.get(deliveryId);
    if (!cal || !delivery) throw new ValidationError("Delivery not found");
    const order = cal.order;
    if (!isQuantityOrder(order)) throw new ValidationError("This order doesn't choose meals by dish");
    if (isDelivered(delivery)) throw new ValidationError("This delivery is already delivered");
    if (delivery.status !== "scheduled") throw new ValidationError("This delivery isn't going out");
    const past = isCutoffPassed(delivery.cutoffAt, now);
    if (past && !actor.staffAfterCutoff) throw new ValidationError("This delivery is locked — its cutoff has passed");
    const listed = (await (await deps.moveEnv(order)).listedDishes(delivery.deliveryDate)) ?? [];
    if (!listed.length) throw new ValidationError("This week's menu isn't released yet");
    const known = picks.length ? new Set((await db.select({ id: s.dishes.id }).from(s.dishes).where(inArray(s.dishes.id, picks.map((p) => p.dishId)))).map((d) => d.id)) : new Set<string>();
    const wanted = new Map<string, number>();
    for (const p of picks) {
      // A dish that left the menu can still be sent at 0, so its saved meals can be cleared.
      if (!known.has(p.dishId) || (!listed.includes(p.dishId) && p.quantity > 0)) throw new ValidationError("That dish isn't on this delivery's menu");
      wanted.set(p.dishId, p.quantity);
    }
    const total = sum([...wanted.values()]);
    if (past ? total !== delivery.tiffinUnits : total > delivery.tiffinUnits) {
      throw new ValidationError(past ? `Account for all ${delivery.tiffinUnits} meals` : `This delivery holds ${delivery.tiffinUnits} meals`);
    }
    // A row left out is kept at 0, so a holiday undo can still tell the customer changed it.
    for (const r of cal.picksOf(delivery.id)) {
      cal.updatePick(r.id, { quantity: wanted.get(r.dishId) ?? 0, autoQuantity: 0, updatedBy: actor.id });
      wanted.delete(r.dishId);
    }
    for (const [dishId, quantity] of wanted) {
      if (quantity > 0) cal.insertPick(delivery.id, { dishId, quantity, organizationId: delivery.organizationId, createdBy: actor.id, updatedBy: actor.id });
    }
    await cal.commit(still);
  });
}

/**
 * After a released week drops dishes: their choices go from meal deliveries of that week that can still change. One commit per order, so
 * one order failing leaves the others done; the call is safe to repeat.
 */
export async function clearRemovedDishes(db: Db, menuWeekId: string, dishIds: string[], deps: CalendarDeps, now = Date.now()): Promise<{ orders: number; failed: string[] }> {
  const out = { orders: 0, failed: [] as string[] };
  if (!dishIds.length) return out;
  const [week] = await db.select({ weekStart: s.menuWeeks.weekStart, foodCategory: s.menuWeeks.foodCategory }).from(s.menuWeeks).where(eq(s.menuWeeks.id, menuWeekId)).limit(1);
  if (!week) return out;
  // Every order with an open delivery in that week, not only those holding the dish: a save that read the old menu has not committed its row yet.
  const candidates = await db.selectDistinct({ id: s.deliveries.orderId }).from(s.deliveries)
    .innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId)).innerJoin(s.plans, eq(s.plans.id, s.orders.planId))
    .where(and(
      eq(s.orders.ordering, "quantity"), eq(s.deliveries.status, "scheduled"), eq(s.plans.foodCategory, week.foodCategory),
      gte(s.deliveries.deliveryDate, week.weekStart), lte(s.deliveries.deliveryDate, addDaysIso(week.weekStart, 6)),
    ));
  for (const { id } of candidates.toSorted((a, b) => a.id.localeCompare(b.id))) {
    try {
      await withOrderLock(id, async (still) => {
        const cal = await Calendar.load(db, id, now);
        if (!cal) return;
        const today = appTodayIso((await deps.settings(cal.order)).timezone, now);
        for (const d of cal.deliveries.values()) {
          if (!isOpen(d, today) || d.deliveryDate < week.weekStart || d.deliveryDate > addDaysIso(week.weekStart, 6)) continue;
          const gone = cal.picksOf(d.id).filter((p) => dishIds.includes(p.dishId)).map((p) => p.id);
          if (gone.length) cal.deletePicks(d.id, gone);
        }
        await cal.commit(still);
        out.orders++;
      });
    } catch {
      out.failed.push(id);
    }
  }
  return out;
}
