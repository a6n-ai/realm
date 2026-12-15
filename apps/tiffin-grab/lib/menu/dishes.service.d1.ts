import { NotFoundError, ValidationError } from "@foundry/commons";
import { makePublicId } from "@foundry/database";
import { eq, ne } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { RESOURCES } from "@/lib/catalog/resource-config";
import { dishNameKey } from "@/lib/menu/similar-dishes";
import { parsePatch } from "@/lib/services/parse-patch";
import { commit, guard, type AuditHook } from "./batch.d1";

export type DishEffects = { actorId?: string | null; audit?: AuditHook };

const schema = RESOURCES.dishes!.schema;
const newDishId = makePublicId("dsh");

function isDuplicateDishName(err: unknown): boolean {
  for (let e = err as { message?: string; cause?: unknown } | undefined, i = 0; e && i < 4; e = e.cause as typeof e, i++) {
    if (/UNIQUE constraint failed: dishes\.name/i.test(String(e.message ?? ""))) return true;
  }
  return false;
}

async function assertNoDuplicate(db: Db, name: string, exceptId?: string): Promise<void> {
  const key = dishNameKey(name);
  const rows = await db
    .select({ name: s.dishes.name, active: s.dishes.active })
    .from(s.dishes)
    .where(exceptId ? ne(s.dishes.id, exceptId) : undefined);
  const dup = rows.find((r) => dishNameKey(r.name) === key);
  if (dup) {
    throw new ValidationError(`"${dup.name}" already exists${dup.active ? "" : " (inactive, restore it instead)"}. Use that dish.`);
  }
}

async function resolvePlanId(db: Db, planId: string): Promise<string> {
  const [plan] = await db.select({ id: s.plans.id }).from(s.plans).where(eq(s.plans.id, planId)).limit(1);
  if (!plan) throw new Error("Unknown plan");
  return plan.id;
}

async function readDish(db: Db, id: string) {
  const [row] = await db.select().from(s.dishes).where(eq(s.dishes.id, id)).limit(1);
  if (!row) throw new NotFoundError(`Not found: ${id}`);
  return row;
}

export async function createDish(db: Db, values: Record<string, unknown>, fx: DishEffects = {}) {
  const { planId, ...rest } = schema.parse(values) as { planId: string; name: string } & Record<string, unknown>;
  await assertNoDuplicate(db, rest.name);
  const resolvedPlanId = await resolvePlanId(db, planId);
  const id = newDishId();
  const actor = { createdBy: fx.actorId ?? null, updatedBy: fx.actorId ?? null };
  try {
    await commit(
      db,
      [
        guard("EXISTS (SELECT 1 FROM plans WHERE id = ?)", [resolvedPlanId]),
        db.insert(s.dishes).values({ ...rest, id, planId: resolvedPlanId, ...actor } as never),
      ],
      () => new Error("Unknown plan"),
    );
  } catch (e) {
    if (isDuplicateDishName(e)) await assertNoDuplicate(db, rest.name);
    throw e;
  }
  await fx.audit?.({ entity: "dishes", entityPublicId: id, operation: "create", changes: { ...rest, planId: resolvedPlanId } });
  return readDish(db, id);
}

export async function updateDish(db: Db, id: string, patch: Record<string, unknown>, fx: DishEffects = {}) {
  const { planId, ...rest } = parsePatch(schema, patch) as { planId?: string; name?: string } & Record<string, unknown>;
  await readDish(db, id);
  if (typeof rest.name === "string") await assertNoDuplicate(db, rest.name, id);
  const resolvedPlanId = planId ? await resolvePlanId(db, planId) : undefined;
  const changes = { ...rest, ...(resolvedPlanId ? { planId: resolvedPlanId } : {}) };
  if (Object.keys(changes).length) {
    try {
      await commit(
        db,
        [
          guard(
            resolvedPlanId
              ? "EXISTS (SELECT 1 FROM dishes WHERE id = ?) AND EXISTS (SELECT 1 FROM plans WHERE id = ?)"
              : "EXISTS (SELECT 1 FROM dishes WHERE id = ?)",
            resolvedPlanId ? [id, resolvedPlanId] : [id],
          ),
          db.update(s.dishes).set({ ...changes, updatedBy: fx.actorId ?? null, updatedAt: Date.now() } as never).where(eq(s.dishes.id, id)),
        ],
        () => new NotFoundError(`Not found: ${id}`),
      );
    } catch (e) {
      if (isDuplicateDishName(e) && typeof rest.name === "string") await assertNoDuplicate(db, rest.name, id);
      throw e;
    }
    await fx.audit?.({ entity: "dishes", entityPublicId: id, operation: "update", changes });
  }
  return readDish(db, id);
}

export async function deleteDish(db: Db, id: string, fx: DishEffects = {}): Promise<number> {
  await readDish(db, id);
  await commit(
    db,
    [
      guard("EXISTS (SELECT 1 FROM dishes WHERE id = ?)", [id]),
      db.update(s.dishes).set({ active: false, updatedBy: fx.actorId ?? null, updatedAt: Date.now() } as never).where(eq(s.dishes.id, id)),
    ],
    () => new NotFoundError(`Not found: ${id}`),
  );
  await fx.audit?.({ entity: "dishes", entityPublicId: id, operation: "update", changes: { active: false } });
  return 1;
}
