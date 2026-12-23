// D1 sibling of swap-options.service.ts: the authoritative swap options for a delivery's eating day. Reads only.
import { and, asc, eq, sql } from "drizzle-orm";
import { ValidationError } from "@foundry/commons";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { OrderRow } from "@/lib/deliveries/calendar/calendar";
import { swapAppliesTo } from "@/lib/deliveries/schedule/coverage";
import { assertMutable } from "@/lib/deliveries/deliveries.service.d1";
import { swapPairsForMealSize } from "@/lib/menu/dish-categories.d1";
import { computeAllSwapOptions, type CompositionContext, type SwapOption } from "@/lib/menu/meal-validation";
import { actorOrderScope, type PickActor } from "@/lib/menu/meal-picks.service.d1";
import { d1SwapEnv } from "@/lib/menu/swap-env.d1";
import type { SwapRow } from "@/lib/menu/swap-rules";

/** Swap composition for an order's meal: only the meal size's own rows. Add-on rows never enter it, so no swap can take an add-on. */
export function loadCompositionContext(db: Db, order: Pick<OrderRow, "id" | "mealSizeId" | "categoryCounts">): Promise<CompositionContext> {
  return d1SwapEnv(db).composition(order as OrderRow);
}

/** `actor` is required: a delivery the actor cannot reach reads as not found. A delivery past its cutoff is refused, as the apply is. */
export async function listValidSwapOptionsForDelivery(
  db: Db,
  actor: PickActor,
  deliveryId: string,
  opts?: {
    forDate?: string;
    hideUnavailable?: boolean;
    provisionalSwaps?: { fromCategory: string; toCategory: string; qtyFrom: number; qtyTo: number; fromRow?: number | null; receiveTu?: number | null }[];
    omitSwapPublicIds?: string[];
    now?: number;
  },
): Promise<SwapOption[]> {
  const [found] = await db.select({ row: s.deliveries, order: s.orders }).from(s.deliveries)
    .innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId))
    .where(and(eq(s.deliveries.id, deliveryId), actorOrderScope(actor))).limit(1);
  if (!found) throw new ValidationError("Delivery not found");
  const { row, order } = found;
  assertMutable(row, opts?.now);
  const eatingDate = opts?.forDate ?? row.deliveryDate;
  const [composition, pairs, appliedRows] = await Promise.all([
    loadCompositionContext(db, order),
    swapPairsForMealSize(db, order.mealSizeId),
    db.select().from(s.deliveryCategorySwaps).where(eq(s.deliveryCategorySwaps.deliveryId, row.id)).orderBy(asc(s.deliveryCategorySwaps.createdAt), sql`rowid`),
  ]);
  const omit = new Set(opts?.omitSwapPublicIds ?? []);
  const applied: SwapRow[] = appliedRows
    .filter((r) => !omit.has(r.id) && swapAppliesTo(r.forDate, row.deliveryDate, eatingDate))
    .map((r) => ({ fromCategory: r.fromCategory, toCategory: r.toCategory, qtyFrom: r.qtyFrom, qtyTo: r.qtyTo, fromRow: r.fromRow, receiveTu: r.receiveTu }));
  for (const p of opts?.provisionalSwaps ?? []) {
    if (p.qtyFrom > 0) applied.push({ fromCategory: p.fromCategory, toCategory: p.toCategory, qtyFrom: p.qtyFrom, qtyTo: p.qtyTo, fromRow: p.fromRow ?? null, receiveTu: p.receiveTu ?? null });
  }
  return computeAllSwapOptions({ composition, applied, pairs, hideUnavailable: opts?.hideUnavailable ?? true });
}
