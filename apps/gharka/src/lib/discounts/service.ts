import { newId } from "@foundry/database";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";
import type { DiscountRule } from "./pricing";
import type { SaveDiscountInput } from "./schemas";

export type DiscountRow = DiscountRule & { id: string; active: boolean };
export type DiscountResult = { ok: true; id: string } | { ok: false; code: "not_found" | "duplicate" };

export function createDiscountService(db: CrmDb, org: string, now: () => number = Date.now) {
  return {
    async list(): Promise<DiscountRow[]> {
      const rows = await db.all<{ id: string; label: string; min_days: number; pct: number; active: number }>(
        sql`SELECT id, label, min_days, pct, active FROM discounts WHERE organization_id = ${org} ORDER BY min_days`,
      );
      return rows.map((r) => ({ id: r.id, label: r.label, minDays: r.min_days, pct: r.pct, active: r.active === 1 }));
    },

    /** The rules pricing uses. */
    async active(): Promise<DiscountRule[]> {
      const rows = await db.all<{ label: string; min_days: number; pct: number }>(sql`SELECT label, min_days, pct FROM discounts WHERE organization_id = ${org} AND active = 1`);
      return rows.map((r) => ({ label: r.label, minDays: r.min_days, pct: r.pct }));
    },

    async save(input: SaveDiscountInput, actor: Actor): Promise<DiscountResult> {
      const pct = Math.round(input.percent * 100);
      // Two active rules for the same length would make the price depend on which one wins.
      const [clash] = await db.all(sql`SELECT 1 FROM discounts WHERE organization_id = ${org} AND min_days = ${input.minDays} AND active = 1
        ${input.id ? sql`AND id <> ${input.id}` : sql``}`);
      if (clash && input.active) return { ok: false, code: "duplicate" };
      const at = now();
      if (input.id) {
        const r = await db.run(sql`UPDATE discounts SET label = ${input.label}, min_days = ${input.minDays}, pct = ${pct}, active = ${input.active ? 1 : 0},
          updated_at = ${at}, updated_by = ${actor.userId} WHERE id = ${input.id} AND organization_id = ${org}`);
        return r.meta.changes ? { ok: true, id: input.id } : { ok: false, code: "not_found" };
      }
      const id = newId("dsc");
      await db.run(sql`INSERT INTO discounts (id, created_at, created_by, updated_at, updated_by, organization_id, label, min_days, pct, active)
        VALUES (${id}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${input.label}, ${input.minDays}, ${pct}, ${input.active ? 1 : 0})`);
      return { ok: true, id };
    },
  };
}
