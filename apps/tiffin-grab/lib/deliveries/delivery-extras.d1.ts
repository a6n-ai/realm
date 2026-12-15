import { asc, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { chunks } from "@/lib/menu/batch.d1";
import type { MoveIn } from "./delivery-extras.pure";

export { extraTiffinLabel, extraTiffinLabelAt, type MoveIn } from "./delivery-extras.pure";

/** Eat dates of each trip's extra tiffins (one entry per extra, so a date can repeat). */
export async function loadExtraDates(db: Db, deliveryIds: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (deliveryIds.length === 0) return out;
  for (const slice of chunks(deliveryIds)) {
    const rows = await db.select({ deliveryId: s.deliveryExtraTiffins.deliveryId, eatDate: s.deliveryExtraTiffins.eatDate })
      .from(s.deliveryExtraTiffins).where(inArray(s.deliveryExtraTiffins.deliveryId, slice));
    for (const r of rows) {
      if (r.deliveryId == null) continue;
      (out.get(r.deliveryId) ?? out.set(r.deliveryId, []).get(r.deliveryId)!).push(r.eatDate);
    }
  }
  return out;
}

/** Moves landing on each trip, oldest first — the order its extra tiffins were added in. */
export async function loadMovesIn(db: Db, deliveryIds: string[]): Promise<Map<string, MoveIn[]>> {
  const out = new Map<string, MoveIn[]>();
  if (deliveryIds.length === 0) return out;
  // Single json_each query preserves insertion order (created_at, rowid) across all ids without tripping the 100-param cap.
  const rows = await db
    .select({ deliveryId: s.deliveryMoves.toDeliveryId, toEatDate: s.deliveryMoves.toEatDate, fromEatDate: s.deliveryMoves.fromEatDate })
    .from(s.deliveryMoves)
    .where(sql`${s.deliveryMoves.toDeliveryId} in (select value from json_each(${JSON.stringify(deliveryIds)}))`)
    .orderBy(asc(s.deliveryMoves.createdAt), sql`${s.deliveryMoves}.rowid`);
  for (const m of rows) (out.get(m.deliveryId) ?? out.set(m.deliveryId, []).get(m.deliveryId)!).push({ toEatDate: m.toEatDate, fromEatDate: m.fromEatDate });
  return out;
}
