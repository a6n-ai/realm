import { newId } from "@foundry/database";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";
import { DEFAULT_RULES } from "../rules";
import type { DiscountRule } from "./pricing";
import type { DiscountKind, SaveCapInput, SaveDiscountInput } from "./schemas";

export type DiscountRow = Required<DiscountRule> & { id: string; active: boolean; startsOn: string | null; endsOn: string | null };
export type DiscountResult = { ok: true; id: string } | { ok: false; code: "not_found" | "duplicate" };

type Raw = { id: string; label: string; kind: DiscountKind; target_id: string | null; min_days: number; pct: number; amount: number | null; active: number; starts_on: string | null; ends_on: string | null };
const rule = (r: Raw) => ({ label: r.label, kind: r.kind, targetId: r.target_id, minDays: r.min_days, pct: r.pct, amount: r.amount });

export function createDiscountService(db: CrmDb, org: string, now: () => number = Date.now) {
  return {
    async list(): Promise<DiscountRow[]> {
      const rows = await db.all<Raw>(sql`SELECT id, label, kind, target_id, min_days, pct, amount, active, starts_on, ends_on FROM discounts
        WHERE organization_id = ${org} ORDER BY kind, min_days, label`);
      return rows.map((r) => ({ id: r.id, ...rule(r), active: r.active === 1, startsOn: r.starts_on, endsOn: r.ends_on }));
    },

    /** The rules pricing uses on `today` (YYYY-MM-DD in the business timezone). */
    async active(today: string): Promise<DiscountRule[]> {
      const rows = await db.all<Raw>(sql`SELECT label, kind, target_id, min_days, pct, amount FROM discounts WHERE organization_id = ${org} AND active = 1
        AND (starts_on IS NULL OR starts_on <= ${today}) AND (ends_on IS NULL OR ends_on >= ${today})`);
      return rows.map(rule);
    },

    /** The most all discounts together may take off, percent x100; null is no limit. */
    async cap(): Promise<number | null> {
      const [row] = await db.all<{ max_discount_pct: number | null }>(sql`SELECT max_discount_pct FROM app_settings WHERE organization_id = ${org}`);
      return row?.max_discount_pct ?? null;
    },

    async saveCap(input: SaveCapInput, actor: Actor): Promise<void> {
      const at = now();
      const pct = input.maxPercent === null ? null : Math.round(input.maxPercent * 100);
      // A kitchen that never saved Settings gets the defaults with its cap.
      await db.run(sql`INSERT INTO app_settings (id, created_at, created_by, updated_at, updated_by, organization_id, time_zone, delivery_days, cutoff_hour, max_discount_pct)
        VALUES (${newId("set")}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${DEFAULT_RULES.timeZone}, ${DEFAULT_RULES.deliveryDays.join(",")}, ${DEFAULT_RULES.cutoffHour}, ${pct})
        ON CONFLICT (organization_id) DO UPDATE SET max_discount_pct = excluded.max_discount_pct, updated_at = excluded.updated_at, updated_by = excluded.updated_by`);
    },

    async save(input: SaveDiscountInput, actor: Actor): Promise<DiscountResult> {
      const targetId = input.kind === "duration" ? null : (input.targetId ?? null);
      const minDays = input.kind === "duration" ? input.minDays! : 0;
      const pct = Math.round((input.percent ?? 0) * 100);
      const amount = input.amountAed === undefined ? null : Math.round(input.amountAed * 100);
      if (targetId) {
        const [found] = await db.all(sql`SELECT 1 FROM ${sql.raw(input.kind === "delivery" ? "delivery_frequencies" : "meal_sizes")} WHERE id = ${targetId} AND organization_id = ${org}`);
        if (!found) return { ok: false, code: "not_found" };
      }
      const [startsOn, endsOn, active] = [input.startsOn ?? null, input.endsOn ?? null, input.active ? 1 : 0];
      // Two rules for the same thing on the same date would both apply.
      const [clash] = await db.all(sql`SELECT 1 FROM discounts WHERE organization_id = ${org} AND kind = ${input.kind} AND coalesce(target_id, '') = ${targetId ?? ""}
        AND min_days = ${minDays} AND active = 1
        AND (starts_on IS NULL OR starts_on <= ${endsOn ?? "9999-12-31"}) AND (ends_on IS NULL OR ends_on >= ${startsOn ?? "0000-01-01"}) ${input.id ? sql`AND id <> ${input.id}` : sql``}`);
      if (clash && input.active) return { ok: false, code: "duplicate" };
      const at = now();
      if (input.id) {
        const r = await db.run(sql`UPDATE discounts SET label = ${input.label}, kind = ${input.kind}, target_id = ${targetId}, min_days = ${minDays}, pct = ${pct},
          amount = ${amount}, starts_on = ${startsOn}, ends_on = ${endsOn}, active = ${active}, updated_at = ${at}, updated_by = ${actor.userId}
          WHERE id = ${input.id} AND organization_id = ${org}`);
        return r.meta.changes ? { ok: true, id: input.id } : { ok: false, code: "not_found" };
      }
      const id = newId("dsc");
      await db.run(sql`INSERT INTO discounts (id, created_at, created_by, updated_at, updated_by, organization_id, label, kind, target_id, min_days, pct, amount, starts_on, ends_on, active)
        VALUES (${id}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${input.label}, ${input.kind}, ${targetId}, ${minDays}, ${pct}, ${amount}, ${startsOn}, ${endsOn}, ${active})`);
      return { ok: true, id };
    },
  };
}
