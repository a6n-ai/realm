// D1 sibling of MealSizeService's composition write (catalog.service.ts). The PG service upserted the parent through the entity base, then
// ran one transaction: replace the items, re-stamp every ongoing order on the size. Here the three steps are ONE batch, so a meal size never
// shows new items while its orders still carry the old counts (or the reverse), and an empty composition can never be committed.
// Not ported: the parent upsert (entity base, Postgres) and the other catalog resources; the action layer evicts the catalog caches after.
import { NotFoundError, ValidationError } from "@foundry/commons";
import { and, count, eq, inArray } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { chunks, commit, guard } from "@/lib/menu/batch.d1";
import { categoryCountsFromItems } from "@/lib/menu/pick-size";
import { ONGOING } from "@/lib/orders/status";
import type { Visible } from "@/lib/tenant/org-scope.d1";

export type CompositionRow = Omit<typeof s.mealSizeItems.$inferInsert, "mealSizeId" | "id">;

// Item rows carry about a dozen columns each; D1 binds at most 100 parameters per statement.
const ITEM_ROWS_PER_INSERT = 6;
const REFUSED = "Meal size not found";

/**
 * Replaces a meal size's items and re-stamps its pending, active and paused orders (category counts and slots). A meal size is shared by
 * every client, so the orders it rewrites belong to all of them: only an actor who sees every client may run it, and anyone else gets the
 * same "not found" a missing size gives, naming nothing.
 */
export async function replaceMealSizeComposition(db: Db, visible: Visible, mealSizeId: string, rows: CompositionRow[], opts: { now?: number } = {}): Promise<{ ordersUpdated: number }> {
  if (visible !== "all") throw new NotFoundError(REFUSED);
  const [size] = await db.select({ id: s.mealSizes.id, active: s.mealSizes.active, custom: s.mealSizes.custom }).from(s.mealSizes).where(eq(s.mealSizes.id, mealSizeId)).limit(1);
  if (!size) throw new NotFoundError(REFUSED);
  if (size.custom) throw new ValidationError("Custom meal sizes are managed by the backend, not Meal Sizes.");
  if (size.active && rows.length === 0) throw new ValidationError("An active meal size needs at least one item");

  const counts = categoryCountsFromItems(rows);
  const [{ n: before }] = await db.select({ n: count() }).from(s.orders).where(and(eq(s.orders.mealSizeId, mealSizeId), inArray(s.orders.status, [...ONGOING])));
  await commit(db, [
    // The size was read active a moment ago; a concurrent retire-and-empty must not be undone by this write.
    guard("EXISTS (SELECT 1 FROM meal_sizes WHERE id = ? AND custom = 0)", [mealSizeId]),
    db.delete(s.mealSizeItems).where(eq(s.mealSizeItems.mealSizeId, mealSizeId)),
    ...chunks(rows, ITEM_ROWS_PER_INSERT).map((part) => db.insert(s.mealSizeItems).values(part.map((r) => ({ ...r, mealSizeId })) as never)),
    db.update(s.orders).set({ categoryCounts: counts, mealSlots: Object.keys(counts), updatedAt: opts.now ?? Date.now() })
      .where(and(eq(s.orders.mealSizeId, mealSizeId), inArray(s.orders.status, [...ONGOING]))),
  ], () => new NotFoundError(REFUSED));
  return { ordersUpdated: before };
}
