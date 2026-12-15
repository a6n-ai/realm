import { atomic, newId } from "@foundry/database";
import { type SQL, sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";
import { kitchenData, menuCycle, pickRule } from "../kitchen/settings";
import type { MealTime } from "../orders/meal-pick";
import {
  type CreateMealTimeInput,
  createMealTimeSchema,
  type SaveCostsInput,
  saveCostsSchema,
  type SaveMenuCycleInput,
  type SavePickRuleInput,
  saveMenuCycleSchema,
  savePickRuleSchema,
  type UpdateMealTimeInput,
  updateMealTimeSchema,
} from "./schemas";

export type MealTimeRow = MealTime & { id: string; sortOrder: number; active: boolean; multiplier: number }; // multiplier x100
export type KitchenSettings = SaveCostsInput & SaveMenuCycleInput & SavePickRuleInput & { maxCycleDays: number; activeTimes: number; activeMain: number };
export type MealTimeResult = { ok: true } | { ok: false; code: "invalid" | "not_found" };

const DAILY_COSTS = ["packagingPerDay", "deliveryPerDay", "labourPerDay"] as const;
const invalid = { ok: false, code: "invalid" } as const;
// Every valid pick of a meal size is priced, and the picks double with each meal time.
const MAX_TIMES = 8;

export function createMealTimeService(db: CrmDb, org: string) {
  const audit = (actor: Actor, action: string, target: string, data: object) => {
    const at = Date.now();
    return sql`INSERT INTO audit_log (id, created_at, created_by, organization_id, action, actor_id, target, data)
      SELECT ${newId("aud")}, ${at}, ${actor.userId}, ${org}, ${action}, ${actor.userId}, ${target}, ${JSON.stringify(data)}`;
  };
  /** Writes these keys into the settings bag and leaves the others as they are. */
  const mergeSettings = async (data: object, action: string, actor: Actor) => {
    const at = Date.now();
    await atomic(db, () => [
      sql`INSERT INTO kitchen_settings (id, created_at, created_by, updated_at, updated_by, organization_id, data)
        VALUES (${newId("kst")}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${JSON.stringify(data)})
        ON CONFLICT(organization_id) DO UPDATE SET data = json_patch(kitchen_settings.data, excluded.data), updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
      audit(actor, action, org, data),
    ]);
  };
  const dailyCosts = (data: Record<string, unknown>) =>
    Object.fromEntries(DAILY_COSTS.map((key) => [key, Number(data[key]) || 0])) as SaveCostsInput;
  /** The last cycle day any active dish has: a longer cycle would have days with no food. */
  const maxCycleDays = async () => {
    const [row] = await db.all<{ n: number }>(sql`SELECT coalesce(max(cycle_day), 0) AS n FROM dishes WHERE organization_id = ${org} AND active = 1`);
    return row.n;
  };

  const activeCounts = async () => {
    const [row] = await db.all<{ times: number; main: number }>(sql`SELECT count(*) AS times, coalesce(sum(main), 0) AS main FROM meal_times WHERE organization_id = ${org} AND active = 1`);
    return { activeTimes: row.times, activeMain: row.main };
  };

  return {
    async list(): Promise<MealTimeRow[]> {
      const rows = await db.all<MealTimeRow>(sql`SELECT id, key, label, icon, main, sort_order AS sortOrder, active, price_multiplier AS multiplier
        FROM meal_times WHERE organization_id = ${org} ORDER BY sort_order, rowid`);
      return rows.map((r) => ({ ...r, main: Boolean(r.main), active: Boolean(r.active) }));
    },

    async create(input: CreateMealTimeInput, actor: Actor): Promise<MealTimeResult> {
      const parsed = createMealTimeSchema.safeParse(input);
      if (!parsed.success) return invalid;
      const { label, icon, sortOrder, active, main, multiplier } = parsed.data;
      const taken = new Set((await db.all<{ key: string }>(sql`SELECT key FROM meal_times WHERE organization_id = ${org}`)).map((t) => t.key));
      if (taken.size >= MAX_TIMES) return invalid;
      // Picks are stored as keys joined by commas, so a key is letters, digits and underscores.
      const base = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "meal";
      let key = base;
      for (let n = 2; taken.has(key); n++) key = `${base}_${n}`;
      const id = newId("mtm");
      const at = Date.now();
      await atomic(db, () => [
        sql`INSERT INTO meal_times (id, created_at, created_by, updated_at, updated_by, organization_id, key, label, icon, sort_order, active, main, price_multiplier)
          VALUES (${id}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${key}, ${label}, ${icon || null}, ${sortOrder}, ${active ? 1 : 0}, ${main ? 1 : 0}, ${Math.round(multiplier * 100)})`,
        audit(actor, "meal_time.create", id, { key, ...parsed.data }),
      ]);
      return { ok: true };
    },

    async update(input: UpdateMealTimeInput, actor: Actor): Promise<MealTimeResult> {
      const parsed = updateMealTimeSchema.safeParse(input);
      if (!parsed.success) return invalid;
      const { id, label, icon, sortOrder, active, main, multiplier } = parsed.data;
      const { minMeals, minMain } = await pickRule(db, org);
      const others = (extra: SQL) => sql`(SELECT count(*) FROM meal_times WHERE organization_id = ${org} AND id <> ${id} AND active = 1 ${extra})`;
      const [upd] = await atomic(db, () => [
        // The guard is in the write, so two saves cannot switch off the last meal times the minimums need between them.
        sql`UPDATE meal_times SET label = ${label}, icon = ${icon || null}, sort_order = ${sortOrder}, active = ${active ? 1 : 0}, main = ${main ? 1 : 0},
            price_multiplier = ${Math.round(multiplier * 100)}, updated_at = ${Date.now()}, updated_by = ${actor.userId}
          WHERE id = ${id} AND organization_id = ${org}
            AND ${others(sql``)} + ${active ? 1 : 0} >= ${minMeals}
            AND ${others(sql`AND main = 1`)} + ${active && main ? 1 : 0} >= ${minMain}`,
        { onlyIfPreviousChanged: 1 as const, query: audit(actor, "meal_time.update", id, parsed.data) },
      ]);
      if ((upd as { meta?: { changes?: number } })?.meta?.changes === 1) return { ok: true };
      const [found] = await db.all(sql`SELECT 1 AS x FROM meal_times WHERE id = ${id} AND organization_id = ${org}`);
      return found ? invalid : { ok: false, code: "not_found" };
    },

    /** The daily cost that does not scale with the food, in fils. The settings hold AED. */
    async fixedFils(): Promise<number> {
      const costs = dailyCosts(await kitchenData(db, org));
      return Math.round(DAILY_COSTS.reduce((sum, key) => sum + costs[key], 0) * 100);
    },

    /** Staff only: the fns ask for kitchen:read. */
    async settings(): Promise<KitchenSettings> {
      const [data, cycle, rule, max, counts] = await Promise.all([kitchenData(db, org), menuCycle(db, org), pickRule(db, org), maxCycleDays(), activeCounts()]);
      return { ...dailyCosts(data), ...cycle, ...rule, maxCycleDays: max, ...counts };
    },

    /** What a pick must hold: saved by staff, 2 meals and 1 main meal until they do. */
    pickRule: () => pickRule(db, org),

    /** Refused when the kitchen does not have that many active meal times, or active main ones. */
    async savePickRule(input: SavePickRuleInput, actor: Actor): Promise<MealTimeResult> {
      const parsed = savePickRuleSchema.safeParse(input);
      if (!parsed.success) return invalid;
      const { activeTimes, activeMain } = await activeCounts();
      if (parsed.data.minMeals > activeTimes || parsed.data.minMain > activeMain) return invalid;
      await mergeSettings(parsed.data, "kitchen.pick_rule", actor);
      return { ok: true };
    },

    async saveCosts(input: SaveCostsInput, actor: Actor): Promise<MealTimeResult> {
      const parsed = saveCostsSchema.safeParse(input);
      if (!parsed.success) return invalid;
      await mergeSettings(parsed.data, "kitchen.costs", actor);
      return { ok: true };
    },

    async saveMenuCycle(input: SaveMenuCycleInput, actor: Actor): Promise<MealTimeResult> {
      const parsed = saveMenuCycleSchema.safeParse(input);
      if (!parsed.success || parsed.data.menuCycleDays > (await maxCycleDays())) return invalid;
      await mergeSettings(parsed.data, "kitchen.menu_cycle", actor);
      return { ok: true };
    },
  };
}
