// The Inquiries Renewals view's recommendations: which open plans staff should act on next, in one ranking.
import { eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { mealSizes, orders, plans, users } from "@/db/schema";
import { UNASSIGNED_OWNER } from "@/lib/list/presets";
import { loadPlanFacts, ownerIdOf, visibleTo } from "./renewal-facts";
import { hydrateRenewalRows, renewalSelect, type DayBounds, type RenewalRow } from "./renewals.service";
import { isEmptyScope, rankPlans, REASON_BY_RANK, type RenewalQueueScope, type RenewalReason } from "./next-renewal.service.pure";

export { rankPlans, type RenewalQueueScope, type RenewalReason };
export type NextRenewalRow = RenewalRow & { reason: RenewalReason };

export async function recommendedRenewals(
  scope: RenewalQueueScope,
  today: string,
  day: DayBounds,
  limit: number,
): Promise<{ rows: NextRenewalRow[]; total: number }> {
  if (isEmptyScope(scope)) return { rows: [], total: 0 };
  const [facts, ownerId] = await Promise.all([
    loadPlanFacts(),
    scope.owner && scope.owner !== UNASSIGNED_OWNER ? ownerIdOf(scope.owner) : Promise.resolve(null),
  ]);
  if (scope.owner && scope.owner !== UNASSIGNED_OWNER && ownerId == null) return { rows: [], total: 0 };
  const seen = visibleTo(scope.visible);
  const mine = facts.filter((p) => seen(p) && (!scope.owner || (scope.owner === UNASSIGNED_OWNER ? p.currentOwner == null : p.currentOwner === ownerId)));
  const ranked = rankPlans(mine, today, day);
  const picked = ranked.slice(0, limit);
  if (!picked.length) return { rows: [], total: 0 };
  const found = await db
    .select(renewalSelect)
    .from(orders)
    .innerJoin(plans, eq(orders.planId, plans.id))
    .innerJoin(mealSizes, eq(orders.mealSizeId, mealSizes.id))
    .leftJoin(users, eq(orders.userId, users.id))
    .where(inArray(orders.id, picked.map((p) => p.fact.id)));
  const byId = new Map(found.map((r) => [String(r.id), r]));
  const inOrder = picked.flatMap((p) => {
    const row = byId.get(String(p.fact.id));
    return row ? [{ row: { ...row, status: p.fact.renewal }, rank: p.rank }] : [];
  });
  const hydrated = await hydrateRenewalRows(inOrder.map((x) => x.row));
  return { rows: hydrated.map((row, i) => ({ ...row, reason: REASON_BY_RANK[inOrder[i].rank] })), total: ranked.length };
}
