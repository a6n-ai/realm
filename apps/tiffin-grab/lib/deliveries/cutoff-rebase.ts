import { cutoffOpenSql } from "@/lib/dates/cutoff-sql";
import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { db, type Tx } from "@/db/client";
import { deliveries, orders, plans } from "@/db/schema";
import { cutoffAtFor, cutoffSettingsFor, type CutoffRules } from "@/lib/settings/cutoff-hour";

/** Re-stamps cutoffAt on still-open delivery rows after the cutoff hour, a dated change or the timezone changes. */
export async function rebaseOpenCutoffs(
  rules: CutoffRules,
  range?: { fromDate: string; untilDate: string | null },
  tx: Tx | typeof db = db,
  category?: string,
): Promise<void> {
  // Missed-ness must stay monotonic: rows whose cutoff already passed are terminal (they may
  // already have spawned a make-up). Only future rows adopt the new cutoff. Take values just
  // read from the database rather than getAppSettings(), which may still serve a stale cached read.
  const now = Date.now();
  // One write per delivery date and category, not per row: prod holds thousands of future rows, and a
  // row-by-row loop could outrun the request.
  const groups = await tx.selectDistinct({ deliveryDate: deliveries.deliveryDate, category: plans.foodCategory })
    .from(deliveries)
    .innerJoin(orders, eq(orders.id, deliveries.orderId))
    .innerJoin(plans, eq(plans.id, orders.planId))
    .where(and(
      cutoffOpenSql(now),
      category ? eq(plans.foodCategory, category) : undefined,
      range && gte(deliveries.deliveryDate, range.fromDate),
      range?.untilDate ? lte(deliveries.deliveryDate, range.untilDate) : undefined,
    ));
  for (const g of groups) {
    const inCategory = tx.select({ id: orders.id }).from(orders)
      .innerJoin(plans, eq(plans.id, orders.planId)).where(eq(plans.foodCategory, g.category));
    // Re-check cutoffAt > now on the write itself: a row whose cutoff lapsed since the SELECT is terminal,
    // and a new future cutoff would double-count a paid drop.
    await tx.update(deliveries)
      .set({ cutoffAt: cutoffAtFor(g.deliveryDate, cutoffSettingsFor(rules, g.category)) })
      .where(and(eq(deliveries.deliveryDate, g.deliveryDate), inArray(deliveries.orderId, inCategory), cutoffOpenSql(now)));
  }
}
