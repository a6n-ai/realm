import { DAY_MS } from "@foundry/commons/util/dates";
import { and, asc, desc, eq, gte, ne, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope.d1";

const WINDOW_MS = 90 * DAY_MS;

async function ranked(
  db: Db,
  visible: Visible,
  orgId: string | null,
  since: number | null,
): Promise<Record<string, string[]>> {
  if (noVisibleOrgs(visible)) return {};
  if (orgId != null && visible !== "all" && !visible.includes(orgId)) return {};
  const cnt = sql<number>`cast(count(*) as integer)`;
  const rows = await db
    .select({ planKey: s.plans.key, publicId: s.mealSizes.id, n: cnt })
    .from(s.orders)
    .innerJoin(s.mealSizes, eq(s.mealSizes.id, s.orders.mealSizeId))
    .innerJoin(s.plans, eq(s.plans.id, s.orders.planId))
    .where(
      and(
        ne(s.orders.status, "cancelled"),
        since == null ? undefined : gte(s.orders.createdAt, since),
        eq(s.mealSizes.trial, false),
        eq(s.mealSizes.custom, false),
        orgScope(s.orders.organizationId, visible),
        orgId ? eq(s.orders.organizationId, orgId) : undefined,
      ),
    )
    .groupBy(s.plans.key, s.mealSizes.id)
    .orderBy(desc(cnt), asc(s.mealSizes.id));
  const out: Record<string, string[]> = {};
  for (const r of rows) (out[r.planKey] ??= []).push(r.publicId);
  return out;
}

/**
 * Per plan, the meal sizes most ordered in the visible scope over the last 90 days,
 * topped up from all-time orders when 90 days has fewer than `limit`.
 */
export async function popularMealSizesByPlan(
  db: Db,
  visible: Visible,
  orgId: string | null,
  limit = 2,
  now = Date.now(),
): Promise<Record<string, string[]>> {
  if (noVisibleOrgs(visible)) return {};
  if (orgId != null && visible !== "all" && !visible.includes(orgId)) return {};
  const [recent, ever] = await Promise.all([
    ranked(db, visible, orgId, now - WINDOW_MS),
    ranked(db, visible, orgId, null),
  ]);
  const out: Record<string, string[]> = {};
  for (const key of new Set([...Object.keys(recent), ...Object.keys(ever)])) {
    out[key] = [...new Set([...(recent[key] ?? []), ...(ever[key] ?? [])])].slice(0, limit);
  }
  return out;
}
