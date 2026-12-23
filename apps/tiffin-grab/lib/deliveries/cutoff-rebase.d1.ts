import { and, eq, gt, gte, inArray, lte } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { commit, type Stmt } from "@/lib/menu/batch.d1";
import { cutoffAtFor, cutoffSettingsFor, type CutoffRules } from "@/lib/settings/cutoff-hour";

type Range = { fromDate: string; untilDate: string | null };

/**
 * The statements that re-stamp cutoffAt on still-open delivery rows, to ride the caller's batch (the rule change and its re-stamp land together).
 * Rows whose cutoff already passed are terminal. One UPDATE per (delivery date, category): prod holds thousands of future rows.
 * The groups are read here, so a delivery materialised between this read and the commit keeps the old stamp until the next rebase.
 */
export async function rebaseOpenCutoffStatements(
  db: Db,
  rules: CutoffRules,
  o: { range?: Range; category?: string; now?: number } = {},
): Promise<Stmt[]> {
  const now = o.now ?? Date.now();
  const { range, category } = o;
  const groups = await db.selectDistinct({ deliveryDate: s.deliveries.deliveryDate, category: s.plans.foodCategory })
    .from(s.deliveries)
    .innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId))
    .innerJoin(s.plans, eq(s.plans.id, s.orders.planId))
    .where(and(
      gt(s.deliveries.cutoffAt, now),
      category ? eq(s.plans.foodCategory, category) : undefined,
      range && gte(s.deliveries.deliveryDate, range.fromDate),
      range?.untilDate ? lte(s.deliveries.deliveryDate, range.untilDate) : undefined,
    ));
  return groups.map((g) => {
    const inCategory = db.select({ id: s.orders.id }).from(s.orders)
      .innerJoin(s.plans, eq(s.plans.id, s.orders.planId)).where(eq(s.plans.foodCategory, g.category));
    // cutoffAt > now is re-checked on the write: a row whose cutoff lapsed since the SELECT is terminal.
    return db.update(s.deliveries)
      .set({ cutoffAt: cutoffAtFor(g.deliveryDate, cutoffSettingsFor(rules, g.category)) })
      .where(and(eq(s.deliveries.deliveryDate, g.deliveryDate), inArray(s.deliveries.orderId, inCategory), gt(s.deliveries.cutoffAt, now)));
  });
}

/** Stand-alone re-stamp (a timezone or base-hour change): the groups' updates in one atomic batch. */
export async function rebaseOpenCutoffs(db: Db, rules: CutoffRules, o: { range?: Range; category?: string; now?: number } = {}): Promise<void> {
  await commit(db, await rebaseOpenCutoffStatements(db, rules, o), () => new Error("Cutoff rebase aborted"));
}
