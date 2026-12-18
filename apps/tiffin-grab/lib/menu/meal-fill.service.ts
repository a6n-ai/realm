import { and, asc, eq, gt, inArray, lte, min } from "drizzle-orm";
import { createLogger } from "@foundry/commons/logger";
import { db } from "@/db/client";
import { deliveries, deliveryDishPicks, orders } from "@/db/schema";
import { appTodayIso } from "@/lib/dates/today";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope";
import { nextLocalMidnightMs } from "@/lib/landing/site-boundaries";
import { eligibleDishes, fillDelivery, openQuantityDeliveryWhere } from "./meal-picks.service";

const log = createLogger("meal-fill");

export type MealFillSummary = { checked: number; filled: number; valid: number; skipped: number; unfixable: number; failed: number };
export type UnfixableDelivery = { deliveryId: bigint; orderPublicId: string; deliveryDate: string; state: "no-menu" | "over" };

/** Saves the automatic counts of every open meal delivery past its cutoff. Each delivery has its own transaction, so one failure stops no other. */
export async function runMealFill(now: number = Date.now()): Promise<MealFillSummary> {
  const { timezone } = await getAppSettings();
  const due = await db.select({ id: deliveries.id }).from(deliveries)
    .innerJoin(orders, eq(orders.id, deliveries.orderId))
    .where(and(openQuantityDeliveryWhere(appTodayIso(timezone)), lte(deliveries.cutoffAt, now)))
    .orderBy(asc(deliveries.cutoffAt), asc(deliveries.id));
  const summary: MealFillSummary = { checked: due.length, filled: 0, valid: 0, skipped: 0, unfixable: 0, failed: 0 };
  for (const { id } of due) {
    try {
      const result = await db.transaction((tx) => fillDelivery(tx, id));
      if (result === "no-menu" || result === "over") summary.unfixable++;
      else summary[result]++;
    } catch (err) {
      summary.failed++;
      log.error({ err, deliveryId: String(id) }, "meal fill failed");
    }
  }
  return summary;
}

/** The earliest cutoff still ahead of `now` on an open meal delivery, or null. A cutoff at exactly `now` is the job's, not the next wake's. */
export async function nextMealCutoff(now: number): Promise<number | null> {
  const { timezone } = await getAppSettings();
  const [row] = await db.select({ at: min(deliveries.cutoffAt) }).from(deliveries)
    .innerJoin(orders, eq(orders.id, deliveries.orderId))
    .where(and(openQuantityDeliveryWhere(appTodayIso(timezone)), gt(deliveries.cutoffAt, now)));
  return row?.at ?? null;
}

/** Deliveries past their cutoff that a fill cannot complete: no released menu, or more meals saved than the delivery holds. Reads only: it never fills. */
export async function listUnfixable(visible: Visible): Promise<UnfixableDelivery[]> {
  if (noVisibleOrgs(visible)) return [];
  const { timezone } = await getAppSettings();
  const found = await db.select({ delivery: deliveries, order: orders }).from(deliveries)
    .innerJoin(orders, eq(orders.id, deliveries.orderId))
    .where(and(openQuantityDeliveryWhere(appTodayIso(timezone)), lte(deliveries.cutoffAt, Date.now()), orgScope(orders.organizationId, visible)))
    .orderBy(asc(deliveries.deliveryDate), asc(deliveries.id));
  if (!found.length) return [];
  const rows = await db.select().from(deliveryDishPicks).where(inArray(deliveryDishPicks.deliveryId, found.map((f) => f.delivery.id)));
  const out: UnfixableDelivery[] = [];
  for (const { delivery, order } of found) {
    const listed = await eligibleDishes(order, delivery.deliveryDate);
    const base = { deliveryId: delivery.id, orderPublicId: order.publicId, deliveryDate: delivery.deliveryDate };
    if (!listed.length) { out.push({ ...base, state: "no-menu" }); continue; }
    const have = rows.filter((r) => r.deliveryId === delivery.id && listed.includes(r.dishId)).reduce((n, r) => n + r.quantity + r.autoQuantity, 0);
    if (have > delivery.tiffinUnits) out.push({ ...base, state: "over" });
  }
  return out;
}

/**
 * When the next run is due: the next meal cutoff, or the next local midnight if that comes first.
 * Both are absolute times, so runs at different minutes book the same wake and chains converge instead of multiplying.
 */
export async function mealFillNextAt(now: number, timezone: string): Promise<number> {
  const midnight = nextLocalMidnightMs(now, timezone);
  try {
    return Math.min((await nextMealCutoff(now)) ?? Infinity, midnight);
  } catch (err) {
    log.error({ err }, "next meal cutoff failed; waking at midnight");
    return midnight;
  }
}
