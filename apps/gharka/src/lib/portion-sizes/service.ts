import { atomic, newId } from "@foundry/database";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";
import { type CreatePortionSizeInput, createPortionSizeSchema, type UpdatePortionSizeInput, updatePortionSizeSchema } from "./schemas";
import { slugKey } from "./pick";

export type PortionSize = { id: string; key: string; name: string; scale: number; sortOrder: number; active: boolean }; // scale x100
export type PortionResult = { ok: true } | { ok: false; code: "invalid" | "not_found" | "in_use"; message?: string };

const invalid = { ok: false, code: "invalid" } as const;
const notFound = { ok: false, code: "not_found" } as const;

/** Names of the active, non-custom meal sizes on this size, of one plan if given. */
export async function activeMealSizesUsing(db: CrmDb, org: string, key: string, planId?: string): Promise<string[]> {
  const rows = await db.all<{ name: string }>(sql`SELECT name FROM meal_sizes
    WHERE organization_id = ${org} AND tier = ${key} AND active = 1 AND custom = 0 ${planId ? sql`AND plan_id = ${planId}` : sql``} ORDER BY name`);
  return rows.map((r) => r.name);
}

export function createPortionSizeService(db: CrmDb, org: string) {
  const audit = (actor: Actor, action: string, target: string, data: object) => {
    const at = Date.now();
    return sql`INSERT INTO audit_log (id, created_at, created_by, organization_id, action, actor_id, target, data)
      SELECT ${newId("aud")}, ${at}, ${actor.userId}, ${org}, ${action}, ${actor.userId}, ${target}, ${JSON.stringify(data)}`;
  };
  const keyOf = async (id: string) =>
    (await db.all<{ key: string }>(sql`SELECT key FROM portion_sizes WHERE id = ${id} AND organization_id = ${org}`))[0]?.key;

  return {
    async list(): Promise<PortionSize[]> {
      const rows = await db.all<PortionSize>(sql`SELECT id, key, name, scale, sort_order AS sortOrder, active
        FROM portion_sizes WHERE organization_id = ${org} ORDER BY sort_order, rowid`);
      return rows.map((r) => ({ ...r, active: Boolean(r.active) }));
    },

    async create(input: CreatePortionSizeInput, actor: Actor): Promise<PortionResult> {
      const parsed = createPortionSizeSchema.safeParse(input);
      if (!parsed.success) return invalid;
      const { name, scale, sortOrder, active } = parsed.data;
      const taken = new Set((await db.all<{ key: string }>(sql`SELECT key FROM portion_sizes WHERE organization_id = ${org}`)).map((s) => s.key));
      const key = slugKey(name, taken);
      const id = newId("psz");
      const at = Date.now();
      await atomic(db, () => [
        sql`INSERT INTO portion_sizes (id, created_at, created_by, updated_at, updated_by, organization_id, key, name, scale, sort_order, active)
          VALUES (${id}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${key}, ${name}, ${Math.round(scale * 100)}, ${sortOrder}, ${active ? 1 : 0})`,
        audit(actor, "portion_size.create", id, { key, ...parsed.data }),
      ]);
      return { ok: true };
    },

    async update(input: UpdatePortionSizeInput, actor: Actor): Promise<PortionResult> {
      const parsed = updatePortionSizeSchema.safeParse(input);
      if (!parsed.success) return invalid;
      const { id, name, scale, sortOrder, active } = parsed.data;
      const key = await keyOf(id);
      if (key === undefined) return notFound;
      // The guard is in the update, so a meal size switched on since the page loaded still blocks it.
      const free = active
        ? sql``
        : sql`AND NOT EXISTS (SELECT 1 FROM meal_sizes u WHERE u.organization_id = ${org} AND u.tier = portion_sizes.key AND u.active = 1 AND u.custom = 0)`;
      const [upd] = await atomic(db, () => [
        sql`UPDATE portion_sizes SET name = ${name}, scale = ${Math.round(scale * 100)}, sort_order = ${sortOrder}, active = ${active ? 1 : 0},
            updated_at = ${Date.now()}, updated_by = ${actor.userId}
          WHERE id = ${id} AND organization_id = ${org} ${free}`,
        { onlyIfPreviousChanged: 1 as const, query: audit(actor, "portion_size.update", id, parsed.data) },
      ]);
      if ((upd as { meta?: { changes?: number } })?.meta?.changes === 1) return { ok: true };
      const names = active ? [] : await activeMealSizesUsing(db, org, key);
      return names.length ? { ok: false, code: "in_use", message: `Used by ${names.join(", ")}. Switch those meal sizes off first.` } : notFound;
    },

    async remove(id: string, actor: Actor): Promise<PortionResult> {
      const [del] = await atomic(db, () => [
        // The guard is in the delete, so a use made since the page loaded still blocks it.
        sql`DELETE FROM portion_sizes WHERE id = ${id} AND organization_id = ${org}
          AND NOT EXISTS (SELECT 1 FROM plan_sizes u WHERE u.organization_id = ${org} AND u.size_key = portion_sizes.key)
          AND NOT EXISTS (SELECT 1 FROM meal_sizes u WHERE u.organization_id = ${org} AND u.tier = portion_sizes.key)
          AND NOT EXISTS (SELECT 1 FROM orders u WHERE u.organization_id = ${org} AND u.tier = portion_sizes.key)
          AND NOT EXISTS (SELECT 1 FROM inquiries u WHERE u.organization_id = ${org} AND u.tier_interest = portion_sizes.key)`,
        { onlyIfPreviousChanged: 1 as const, query: audit(actor, "portion_size.delete", id, {}) },
      ]);
      if ((del as { meta?: { changes?: number } })?.meta?.changes === 1) return { ok: true };
      return (await keyOf(id)) === undefined
        ? notFound
        : { ok: false, code: "in_use", message: "A plan, meal size, order or inquiry uses this size. Switch it off instead." };
    },
  };
}
