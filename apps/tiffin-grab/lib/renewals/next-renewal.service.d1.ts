import { and, eq, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { UNASSIGNED_OWNER } from "@/lib/list/presets";
import { orgScope } from "@/lib/tenant/org-scope.d1";
import { isEmptyScope, rankPlans, REASON_BY_RANK, type RenewalQueueScope, type RenewalReason } from "./next-renewal.service.pure";
import { loadPlanFacts, ownerIdOf, visibleTo } from "./renewal-facts.d1";
import { hydrateRenewalRows, renewalSelect, type DayBounds, type RenewalPerms, type RenewalRow } from "./renewals.service.d1";

export { rankPlans, type RenewalQueueScope, type RenewalReason };
export type NextRenewalRow = RenewalRow & { reason: RenewalReason };

export async function recommendedRenewals(
  db: Db,
  scope: RenewalQueueScope,
  today: string,
  day: DayBounds,
  limit: number,
  perms: RenewalPerms = { finance: false, wallet: false },
): Promise<{ rows: NextRenewalRow[]; total: number }> {
  if (isEmptyScope(scope)) return { rows: [], total: 0 };
  const [facts, ownerId] = await Promise.all([
    loadPlanFacts(db),
    scope.owner && scope.owner !== UNASSIGNED_OWNER ? ownerIdOf(db, scope.owner) : Promise.resolve(null),
  ]);
  if (scope.owner && scope.owner !== UNASSIGNED_OWNER && ownerId == null) return { rows: [], total: 0 };
  const seen = visibleTo(scope.visible);
  const mine = facts.filter((p) => seen(p) && (!scope.owner || (scope.owner === UNASSIGNED_OWNER ? p.currentOwner == null : p.currentOwner === ownerId)));
  const ranked = rankPlans(mine, today, day);
  const picked = ranked.slice(0, limit);
  if (!picked.length) return { rows: [], total: 0 };
  const idsJson = JSON.stringify(picked.map((p) => p.fact.id));
  const found = await db
    .select(renewalSelect(scope.visible))
    .from(s.orders)
    .innerJoin(s.plans, eq(s.orders.planId, s.plans.id))
    .innerJoin(s.mealSizes, eq(s.orders.mealSizeId, s.mealSizes.id))
    .leftJoin(s.users, eq(s.orders.userId, s.users.id))
    .where(and(sql`${s.orders.id} in (select value from json_each(${idsJson}))`, orgScope(s.orders.organizationId, scope.visible)));
  const byId = new Map(found.map((r) => [r.id, r]));
  const inOrder = picked.flatMap((p) => {
    const row = byId.get(p.fact.id);
    return row ? [{ row: { ...row, status: p.fact.renewal }, rank: p.rank }] : [];
  });
  const hydrated = await hydrateRenewalRows(db, scope.visible, inOrder.map((x) => x.row), perms);
  return { rows: hydrated.map((row, i) => ({ ...row, reason: REASON_BY_RANK[inOrder[i]!.rank]! })), total: ranked.length };
}
