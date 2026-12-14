import { ValidationError } from "@foundry/commons";
import { sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { coveredDates, swapAppliesTo } from "@/lib/deliveries/schedule/coverage";
import { firstBrokenSwap, validateProposedSwap, type CompositionContext } from "@/lib/menu/meal-validation";
import { withOrderLock } from "@/lib/orders/order-lock.d1";
import { isQuantityOrder } from "@/lib/orders/ordering";
import { Calendar, type DeliveryRow, type OrderRow } from "./calendar";

type Rule = { overrides: Parameters<typeof validateProposedSwap>[0]["overrides"]; naturalFallback: boolean; receivesMissing: boolean };

/** The menu facts a swap needs. Production wires the dish-category service; tests hand in fixed ones. */
export type SwapEnv = {
  pairRule(order: OrderRow, fromCategory: string, toCategory: string): Promise<Rule | null>;
  composition(order: OrderRow): Promise<CompositionContext>;
};

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Swaps trade one day's categories: a trial's meal is fixed, and a meal plan has none to trade. */
function assertSwappable(order: OrderRow): void {
  if (order.trialLength != null) throw new ValidationError("A trial can only have its dishes edited.");
  if (isQuantityOrder(order)) throw new ValidationError("A meal plan has no swaps");
}

const assertMutable = (row: DeliveryRow, now: number) => {
  if (isCutoffPassed(row.cutoffAt, now)) throw new ValidationError("This delivery is locked — its cutoff has passed");
};

async function onDelivery<T>(db: Db, deliveryId: string, now: number, work: (cal: Calendar, row: DeliveryRow) => Promise<T>): Promise<T> {
  const [pre] = await db.all<{ order_id: string }>(sql`SELECT order_id FROM deliveries WHERE id = ${deliveryId}`);
  if (!pre) throw new ValidationError("Delivery not found");
  return withOrderLock(pre.order_id, async (still) => {
    const cal = await Calendar.load(db, pre.order_id, now);
    const row = cal?.get(deliveryId);
    if (!cal || !row) throw new ValidationError("Delivery not found");
    const out = await work(cal, row);
    await cal.commit(still);
    return out;
  });
}

/** Final validation lives in lib/menu/meal-validation.ts, shared with the options list, so apply never accepts a quantity the options would not offer. */
export async function applyDeliverySwap(
  db: Db,
  deliveryId: string,
  fromCategory: string,
  toCategory: string,
  fromPicks: number,
  actorId: string | null,
  env: SwapEnv,
  opts: { forDate?: string; fromRow?: number | null; now?: number } = {},
): Promise<void> {
  const { forDate, fromRow, now = Date.now() } = opts;
  if (!Number.isInteger(fromPicks) || fromPicks <= 0) throw new ValidationError("Pick count must be a positive whole number");
  if (fromRow != null && (!Number.isInteger(fromRow) || fromRow < 0)) throw new ValidationError("Row must be a whole number");
  await onDelivery(db, deliveryId, now, async (cal, row) => {
    assertSwappable(cal.order);
    assertMutable(row, now);
    if (row.status !== "scheduled") throw new ValidationError(`Cannot swap on a ${row.status} delivery`);
    const eatingDate = forDate ?? row.deliveryDate;
    if (!ISO.test(eatingDate)) throw new ValidationError("Swap date must be ISO YYYY-MM-DD");
    if (!coveredDates(row).includes(eatingDate)) throw new ValidationError("This delivery doesn't cover that day");
    // NULL keeps legacy semantics (trip's own date) for the readers that resolve it.
    const storedForDate = eatingDate === row.deliveryDate ? null : eatingDate;

    const rule = await env.pairRule(cal.order, fromCategory, toCategory);
    if (!rule) throw new ValidationError(`${fromCategory} can't be swapped for ${toCategory} on this plan`);
    const composition = await env.composition(cal.order);
    const existing = cal.swapsOf(row.id).filter((r) => swapAppliesTo(r.forDate, row.deliveryDate, eatingDate));
    const check = validateProposedSwap({
      composition,
      applied: existing.map((r) => ({ fromCategory: r.fromCategory, toCategory: r.toCategory, qtyFrom: r.qtyFrom, qtyTo: r.qtyTo, fromRow: r.fromRow, receiveTu: r.receiveTu })),
      next: { fromCategory, toCategory, fromPicks, fromRow },
      overrides: rule.overrides,
      naturalFallback: rule.naturalFallback,
      receivesMissing: rule.receivesMissing,
    });
    if (!check.ok) throw new ValidationError(check.reason);

    // Snapshot the derived quantities onto the applied row — never re-read from meal_size_items after this, so a later admin edit to a
    // category's tuAmount can't retroactively change a swap a customer already applied.
    cal.insertSwaps(row.id, [{ fromCategory, toCategory, qtyFrom: fromPicks, qtyTo: check.qtyTo, fromRow: fromRow ?? null, forDate: storedForDate, receiveTu: check.receiveTu } as never]);
    cal.activity({ deliveryId: row.id, type: "category_swap_applied", note: `${fromPicks} ${fromCategory} → ${check.qtyTo} ${toCategory} (eat ${eatingDate})`, createdBy: actorId });
  });
}

export async function removeDeliverySwap(
  db: Db,
  deliveryId: string,
  appliedSwapId: string,
  actorId: string | null,
  env: SwapEnv,
  opts: { forDate?: string; now?: number } = {},
): Promise<void> {
  const { forDate, now = Date.now() } = opts;
  await onDelivery(db, deliveryId, now, async (cal, row) => {
    assertSwappable(cal.order);
    assertMutable(row, now);
    if (row.status !== "scheduled") throw new ValidationError(`Cannot remove a swap on a ${row.status} delivery`);
    const onIt = cal.swapsOf(row.id);
    if (forDate) {
      if (!coveredDates(row).includes(forDate)) throw new ValidationError("This delivery doesn't cover that day");
      const swap = onIt.find((w) => w.id === appliedSwapId);
      if (swap && !swapAppliesTo(swap.forDate, row.deliveryDate, forDate)) throw new ValidationError("Swap not found on that day");
    }
    // Removing a swap can strand one stacked on it (Daal → Raita using the Daal a Sabzi → Daal brought in). Refuse rather than leave a meal
    // that gives up nothing.
    const target = onIt.find((w) => w.id === appliedSwapId);
    if (target) {
      const eatingDate = target.forDate ?? row.deliveryDate;
      const rest = onIt.filter((w) => w !== target && swapAppliesTo(w.forDate, row.deliveryDate, eatingDate));
      if (rest.length > 0) {
        const composition = await env.composition(cal.order);
        const broken = firstBrokenSwap(composition, rest);
        if (broken) {
          const label = (k: string) => composition.labels?.[k] ?? k;
          throw new ValidationError(`Undo the ${label(broken.fromCategory)} → ${label(broken.toCategory)} exchange first — it uses what this one gives.`);
        }
      }
    }
    if (!target) throw new ValidationError("Swap not found on this delivery");
    cal.deleteSwaps(row.id, [target.id]);
    cal.activity({ deliveryId: row.id, type: "category_swap_removed", note: `Removed ${target.fromCategory} → ${target.toCategory}`, createdBy: actorId });
  });
}
