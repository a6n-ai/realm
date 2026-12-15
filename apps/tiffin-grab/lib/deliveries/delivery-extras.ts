import { asc, inArray } from "drizzle-orm";
import type { db } from "@/db/client";
import { deliveryExtraTiffins, deliveryMoves } from "@/db/schema";
import type { MoveIn } from "./delivery-extras.pure";

export { extraTiffinLabel, extraTiffinLabelAt, type MoveIn } from "./delivery-extras.pure";

/** Eat dates of each trip's extra tiffins (one entry per extra, so a date can repeat). */
export async function loadExtraDates(exec: Pick<typeof db, "select">, deliveryIds: bigint[]): Promise<Map<bigint, string[]>> {
  const out = new Map<bigint, string[]>();
  if (deliveryIds.length === 0) return out;
  const rows = await exec.select({ deliveryId: deliveryExtraTiffins.deliveryId, eatDate: deliveryExtraTiffins.eatDate })
    .from(deliveryExtraTiffins).where(inArray(deliveryExtraTiffins.deliveryId, deliveryIds));
  for (const r of rows) (out.get(r.deliveryId) ?? out.set(r.deliveryId, []).get(r.deliveryId)!).push(r.eatDate);
  return out;
}

/** Moves landing on each trip, oldest first — the order its extra tiffins were added in. */
export async function loadMovesIn(exec: Pick<typeof db, "select">, deliveryIds: bigint[]): Promise<Map<bigint, MoveIn[]>> {
  const out = new Map<bigint, MoveIn[]>();
  if (deliveryIds.length === 0) return out;
  const rows = await exec
    .select({ deliveryId: deliveryMoves.toDeliveryId, toEatDate: deliveryMoves.toEatDate, fromEatDate: deliveryMoves.fromEatDate })
    .from(deliveryMoves)
    .where(inArray(deliveryMoves.toDeliveryId, deliveryIds))
    .orderBy(asc(deliveryMoves.id));
  for (const m of rows) (out.get(m.deliveryId) ?? out.set(m.deliveryId, []).get(m.deliveryId)!).push(m);
  return out;
}
