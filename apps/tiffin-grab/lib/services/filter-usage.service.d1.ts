import type { FacetDef } from "@foundry/design-system";
import { and, desc, eq, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { canonicalParams, presetFromCanonical, type FilterPreset } from "@/lib/list/presets";
import { isStaffRole } from "@/lib/roles";

const MAX_CHIPS = 5;
const FETCH = MAX_CHIPS * 3;
const PATH = /^\/dashboard(\/[\w-]+)*$/;
const FIELD = /^[A-Za-z]{1,40}$/;

export type FilterUsageActor = { userId: string; organizationId: string | null };

async function resolveStaffActor(db: Db, actor: FilterUsageActor | null): Promise<FilterUsageActor | null> {
  if (!actor) return null;
  const [u] = await db.select({ role: s.users.role }).from(s.users).where(eq(s.users.id, actor.userId)).limit(1);
  if (!u || !isStaffRole(u.role)) return null;
  let organizationId = actor.organizationId;
  if (!organizationId) {
    const [m] = await db.select({ id: s.member.organizationId }).from(s.member).where(eq(s.member.userId, actor.userId)).limit(1);
    organizationId = m?.id ?? null;
  }
  return { userId: actor.userId, organizationId };
}

/** Records a staff filter combination for future recommendations. No-op for customers or empty filters. */
export async function recordFilterUse(
  db: Db,
  actor: FilterUsageActor | null,
  path: string,
  query: string,
  fields: readonly string[],
  now = Date.now(),
): Promise<void> {
  if (!PATH.test(path) || path.length > 120 || fields.length > 30 || !fields.every((f) => FIELD.test(f))) return;
  const a = await resolveStaffActor(db, actor);
  if (!a) return;
  const params = canonicalParams(new URLSearchParams(query), fields, a.userId);
  if (!params || params.length > 1000) return;
  await db
    .insert(s.listFilterUsage)
    .values({ userId: a.userId, organizationId: a.organizationId, path, params, uses: 1, lastUsedAt: now } as never)
    .onConflictDoUpdate({
      target: [s.listFilterUsage.userId, s.listFilterUsage.path, s.listFilterUsage.params],
      set: { uses: sql`${s.listFilterUsage.uses} + 1`, lastUsedAt: now, organizationId: a.organizationId },
    });
}

/** Viewer's most-used filter combinations on `path`, falling back to their organization's most-used when none exist. */
export async function filterRecommendations(
  db: Db,
  actor: FilterUsageActor | null,
  path: string,
  spec: readonly FacetDef[],
): Promise<FilterPreset[]> {
  if (!PATH.test(path)) return [];
  const a = await resolveStaffActor(db, actor);
  if (!a) return [];
  const toPresets = (rows: { params: string }[]) =>
    rows
      .map((r) => presetFromCanonical(r.params, spec, a.userId))
      .filter((p): p is FilterPreset => p != null)
      .slice(0, MAX_CHIPS);

  const own = await db
    .select({ params: s.listFilterUsage.params })
    .from(s.listFilterUsage)
    .where(and(eq(s.listFilterUsage.userId, a.userId), eq(s.listFilterUsage.path, path)))
    .orderBy(desc(s.listFilterUsage.uses), desc(s.listFilterUsage.lastUsedAt))
    .limit(FETCH);
  const mine = toPresets(own);
  if (mine.length || !a.organizationId) return mine;

  const people = sql<number>`count(distinct ${s.listFilterUsage.userId})`;
  const total = sql<number>`sum(${s.listFilterUsage.uses})`;
  const org = await db
    .select({ params: s.listFilterUsage.params })
    .from(s.listFilterUsage)
    .where(and(eq(s.listFilterUsage.organizationId, a.organizationId), eq(s.listFilterUsage.path, path)))
    .groupBy(s.listFilterUsage.params)
    .orderBy(desc(people), desc(total))
    .limit(FETCH);
  return toPresets(org);
}
