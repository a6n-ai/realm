// D1 sibling of meal-fill.service.ts. Each delivery is filled by the calendar core (own lease + one guarded batch), so one failure stops no other.
import { and, asc, eq, gt, inArray, lte, min } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { APP_DEFAULTS } from "@/db/schema/app-defaults";
import { appTodayIso } from "@/lib/dates/today";
import type { CalendarDeps } from "@/lib/deliveries/calendar/deps";
import { fillDelivery } from "@/lib/deliveries/calendar/picks";
import { chunks } from "@/lib/menu/batch.d1";
import { eligibleDishes, openQuantityDeliveryWhere } from "@/lib/menu/meal-picks.service.d1";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope.d1";

export type MealFillSummary = { checked: number; filled: number; valid: number; skipped: number; unfixable: number; failed: number };
export type UnfixableDelivery = { deliveryId: string; orderPublicId: string; deliveryDate: string; state: "no-menu" | "over" };

const timezoneOf = async (db: Db) => (await db.select({ timezone: s.app.timezone }).from(s.app).limit(1))[0]?.timezone ?? APP_DEFAULTS.timezone;

/** Saves the automatic counts of every open meal delivery past its cutoff. A system job: it has no actor. */
export async function runMealFill(db: Db, deps: CalendarDeps, now: number = Date.now(), onError?: (err: unknown, deliveryId: string) => void): Promise<MealFillSummary> {
  const due = await db.select({ id: s.deliveries.id }).from(s.deliveries)
    .innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId))
    .where(and(openQuantityDeliveryWhere(appTodayIso(await timezoneOf(db), now)), lte(s.deliveries.cutoffAt, now)))
    .orderBy(asc(s.deliveries.cutoffAt), asc(s.deliveries.id));
  const summary: MealFillSummary = { checked: due.length, filled: 0, valid: 0, skipped: 0, unfixable: 0, failed: 0 };
  for (const { id } of due) {
    try {
      const result = await fillDelivery(db, id, deps, now);
      if (result === "no-menu" || result === "over") summary.unfixable++;
      else summary[result]++;
    } catch (err) {
      summary.failed++;
      onError?.(err, id);
    }
  }
  return summary;
}

/** The earliest cutoff still ahead of `now` on an open meal delivery, or null. A cutoff at exactly `now` is the job's, not the next wake's. */
export async function nextMealCutoff(db: Db, now: number): Promise<number | null> {
  const [row] = await db.select({ at: min(s.deliveries.cutoffAt) }).from(s.deliveries)
    .innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId))
    .where(and(openQuantityDeliveryWhere(appTodayIso(await timezoneOf(db), now)), gt(s.deliveries.cutoffAt, now)));
  return row?.at ?? null;
}

/**
 * Deliveries past their cutoff that a fill cannot complete: no released menu, or more meals saved than the delivery holds. Reads only.
 * `visible` is required: an order of an organization the caller cannot see is never listed.
 */
export async function listUnfixable(db: Db, deps: CalendarDeps, visible: Visible, now: number = Date.now()): Promise<UnfixableDelivery[]> {
  if (noVisibleOrgs(visible)) return [];
  const found = await db.select({ delivery: s.deliveries, order: s.orders }).from(s.deliveries)
    .innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId))
    .where(and(openQuantityDeliveryWhere(appTodayIso(await timezoneOf(db), now)), lte(s.deliveries.cutoffAt, now), orgScope(s.orders.organizationId, visible)))
    .orderBy(asc(s.deliveries.deliveryDate), asc(s.deliveries.id));
  if (!found.length) return [];
  const rows: (typeof s.deliveryDishPicks.$inferSelect)[] = [];
  for (const part of chunks(found.map((f) => f.delivery.id))) rows.push(...await db.select().from(s.deliveryDishPicks).where(inArray(s.deliveryDishPicks.deliveryId, part)));
  const out: UnfixableDelivery[] = [];
  for (const { delivery, order } of found) {
    const listed = await eligibleDishes(deps, order, delivery.deliveryDate);
    const base = { deliveryId: delivery.id, orderPublicId: order.id, deliveryDate: delivery.deliveryDate };
    if (!listed.length) { out.push({ ...base, state: "no-menu" }); continue; }
    const have = rows.filter((r) => r.deliveryId === delivery.id && listed.includes(r.dishId)).reduce((n, r) => n + r.quantity + r.autoQuantity, 0);
    if (have > delivery.tiffinUnits) out.push({ ...base, state: "over" });
  }
  return out;
}

/**
 * When the next run is due: the next meal cutoff, or the next local midnight if that comes first. Both are absolute times, so runs at
 * different minutes book the same wake. `nextMidnight` is injected (site-boundaries is Postgres-bound).
 */
export async function mealFillNextAt(db: Db, now: number, timezone: string, nextMidnight: (now: number, timezone: string) => number, onError?: (err: unknown) => void): Promise<number> {
  const midnight = nextMidnight(now, timezone);
  try {
    return Math.min((await nextMealCutoff(db, now)) ?? Infinity, midnight);
  } catch (err) {
    onError?.(err);
    return midnight;
  }
}
