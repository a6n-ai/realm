import { NotFoundError, ValidationError } from "@foundry/commons";
import { makePublicId } from "@foundry/database";
import { asc, eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";

export type LeadSourceEffects = {
  actorId?: string | null;
  invalidate?: () => Promise<void>;
};

const newSourceId = makePublicId("lsr");
const newSubsourceId = makePublicId("lss");

export async function listLeadSources(db: Db) {
  return db.select().from(s.leadSources).orderBy(asc(s.leadSources.label), asc(s.leadSources.id));
}

export async function readLeadSource(db: Db, id: string) {
  const [row] = await db.select().from(s.leadSources).where(eq(s.leadSources.id, id)).limit(1);
  if (!row) throw new NotFoundError(`Not found: ${id}`);
  return row;
}

export async function createLeadSource(
  db: Db,
  values: { key: string; label: string; isInbound?: boolean; active?: boolean },
  fx: LeadSourceEffects = {},
) {
  const key = values.key.trim();
  const label = values.label.trim();
  if (!key || !label) throw new ValidationError("Source key and label are required");
  const now = Date.now();
  const [created] = await db
    .insert(s.leadSources)
    .values({
      id: newSourceId(),
      key,
      label,
      isInbound: values.isInbound ?? true,
      active: values.active ?? true,
      createdAt: now,
      updatedAt: now,
      createdBy: fx.actorId ?? null,
      updatedBy: fx.actorId ?? null,
    } as never)
    .returning();
  await fx.invalidate?.();
  return created!;
}

export async function updateLeadSource(
  db: Db,
  id: string,
  patch: Partial<{ key: string; label: string; isInbound: boolean; active: boolean }>,
  fx: LeadSourceEffects = {},
) {
  await readLeadSource(db, id);
  const [updated] = await db
    .update(s.leadSources)
    .set({ ...patch, updatedAt: Date.now(), updatedBy: fx.actorId ?? null } as never)
    .where(eq(s.leadSources.id, id))
    .returning();
  await fx.invalidate?.();
  return updated!;
}

export async function deleteLeadSource(db: Db, id: string, fx: LeadSourceEffects = {}): Promise<number> {
  await updateLeadSource(db, id, { active: false }, fx);
  return 1;
}

export async function listLeadSubsources(db: Db) {
  return db.select().from(s.leadSubsources).orderBy(asc(s.leadSubsources.label), asc(s.leadSubsources.id));
}

export async function readLeadSubsource(db: Db, id: string) {
  const [row] = await db.select().from(s.leadSubsources).where(eq(s.leadSubsources.id, id)).limit(1);
  if (!row) throw new NotFoundError(`Not found: ${id}`);
  return row;
}

export async function createLeadSubsource(
  db: Db,
  values: { sourceId: string; key: string; label: string; active?: boolean },
  fx: LeadSourceEffects = {},
) {
  const key = values.key.trim();
  const label = values.label.trim();
  if (!key || !label) throw new ValidationError("Subsource key and label are required");
  const [parent] = await db.select({ id: s.leadSources.id }).from(s.leadSources).where(eq(s.leadSources.id, values.sourceId)).limit(1);
  if (!parent) throw new ValidationError("Unknown lead source");
  const now = Date.now();
  const [created] = await db
    .insert(s.leadSubsources)
    .values({
      id: newSubsourceId(),
      sourceId: parent.id,
      key,
      label,
      active: values.active ?? true,
      createdAt: now,
      updatedAt: now,
      createdBy: fx.actorId ?? null,
      updatedBy: fx.actorId ?? null,
    } as never)
    .returning();
  await fx.invalidate?.();
  return created!;
}

export async function updateLeadSubsource(
  db: Db,
  id: string,
  patch: Partial<{ sourceId: string; key: string; label: string; active: boolean }>,
  fx: LeadSourceEffects = {},
) {
  await readLeadSubsource(db, id);
  if (patch.sourceId) {
    const [parent] = await db.select({ id: s.leadSources.id }).from(s.leadSources).where(eq(s.leadSources.id, patch.sourceId)).limit(1);
    if (!parent) throw new ValidationError("Unknown lead source");
  }
  const [updated] = await db
    .update(s.leadSubsources)
    .set({ ...patch, updatedAt: Date.now(), updatedBy: fx.actorId ?? null } as never)
    .where(eq(s.leadSubsources.id, id))
    .returning();
  await fx.invalidate?.();
  return updated!;
}

export async function deleteLeadSubsource(db: Db, id: string, fx: LeadSourceEffects = {}): Promise<number> {
  await updateLeadSubsource(db, id, { active: false }, fx);
  return 1;
}

/** Sources and sub-sources a staff member can pick on a new order, lead or customer: inactive ones are hidden. */
export async function listActiveLeadSources(db: Db): Promise<{ key: string; label: string; subs: { key: string; label: string }[] }[]> {
  const [sourceRows, subRows] = await Promise.all([
    db.select({ id: s.leadSources.id, key: s.leadSources.key, label: s.leadSources.label, active: s.leadSources.active }).from(s.leadSources),
    db.select({ sourceId: s.leadSubsources.sourceId, key: s.leadSubsources.key, label: s.leadSubsources.label, active: s.leadSubsources.active }).from(s.leadSubsources),
  ]);
  return sourceRows
    .filter((src) => src.active)
    .map((src) => ({
      key: src.key,
      label: src.label,
      subs: subRows.filter((sub) => sub.active && sub.sourceId === src.id).map((sub) => ({ key: sub.key, label: sub.label })),
    }));
}

/**
 * Case-insensitive key/label -> canonical key lookups for the spreadsheet import, scoped so a
 * subsource only resolves within its own parent source.
 */
export async function loadLeadSourceAliases(db: Db): Promise<{ sourceByAlias: Map<string, string>; subByParentAndAlias: Map<string, Map<string, string>> }> {
  const [sourceRows, subRows] = await Promise.all([
    db.select({ key: s.leadSources.key, label: s.leadSources.label }).from(s.leadSources),
    db
      .select({ key: s.leadSubsources.key, label: s.leadSubsources.label, parentKey: s.leadSources.key })
      .from(s.leadSubsources)
      .innerJoin(s.leadSources, eq(s.leadSubsources.sourceId, s.leadSources.id)),
  ]);
  const sourceByAlias = new Map<string, string>();
  for (const src of sourceRows) {
    sourceByAlias.set(src.key.toLowerCase(), src.key);
    sourceByAlias.set(src.label.toLowerCase(), src.key);
  }
  const subByParentAndAlias = new Map<string, Map<string, string>>();
  for (const sub of subRows) {
    const m = subByParentAndAlias.get(sub.parentKey) ?? new Map<string, string>();
    m.set(sub.key.toLowerCase(), sub.key);
    m.set(sub.label.toLowerCase(), sub.key);
    subByParentAndAlias.set(sub.parentKey, m);
  }
  return { sourceByAlias, subByParentAndAlias };
}

/** Facet dropdown options for the Leads list filter bar. */
export async function loadSourceOptionsD1(db: Db): Promise<{
  sources: { value: string; label: string }[];
  subsources: { value: string; label: string; parent: string }[];
}> {
  const [sourceRows, subRows] = await Promise.all([
    db.select({ value: s.leadSources.key, label: s.leadSources.label }).from(s.leadSources),
    db
      .select({ value: s.leadSubsources.key, label: s.leadSubsources.label, parent: s.leadSources.key })
      .from(s.leadSubsources)
      .innerJoin(s.leadSources, eq(s.leadSubsources.sourceId, s.leadSources.id)),
  ]);
  return { sources: sourceRows, subsources: subRows };
}
