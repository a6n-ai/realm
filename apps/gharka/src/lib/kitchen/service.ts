import { atomic, newId } from "@foundry/database";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";
import { costPer100gServed, type Line, type Tier, totals, type Totals } from "./nutrition";

export const SLOTS = [
  { code: "BF", label: "Breakfast" },
  { code: "S1", label: "Mid-morning" },
  { code: "LN", label: "Lunch" },
  { code: "S2", label: "Evening snack" },
  { code: "DN", label: "Dinner" },
] as const;

export type PlanRow = {
  key: string;
  name: string;
  description: string | null;
  vegOnly: boolean;
  kcal: Record<Tier, number>;
  protein: Record<Tier, number | null>;
  priceAed: Record<Tier, number>;
};
export type IngredientRow = {
  id: string;
  key: string;
  name: string;
  group: string;
  veg: boolean;
  per100g: { kcal: number; protein: number; carbs: number; fat: number; fibre: number };
  buyAedPerKg: number;
  yieldPct: number;
  costPer100g: number;
  usedIn: number;
};
export type DishRow = { id: string; code: string; option: string; name: string; veg: boolean; region: string | null; description: string | null; byPlan: Record<string, Totals> };
export type DishDetail = DishRow & {
  cycleDay: number;
  slot: string;
  lines: { planKey: string; role: string; ingredient: string; gramsS: number; gramsM: number; gramsL: number }[];
};
export type KitchenResult = { ok: true } | { ok: false; code: "invalid" | "not_found" };

type LineRow = { dish_id: string; plan_key: string; role: string; ing_name: string; grams_s: number; grams_m: number; grams_l: number } & Record<
  "kcal" | "protein" | "carbs" | "fat" | "fibre" | "buy_per_kg" | "yield",
  number
>;

const asLine = (r: LineRow): Line => ({
  gramsS: r.grams_s,
  gramsM: r.grams_m,
  gramsL: r.grams_l,
  ingredient: { kcal: r.kcal, protein: r.protein, carbs: r.carbs, fat: r.fat, fibre: r.fibre, buyPerKg: r.buy_per_kg, yield: r.yield },
});

// The kitchen tables, bound to one organisation. Nutrition and cost are computed here from recipe lines.
export function createKitchenService(db: CrmDb, org: string) {
  const linesFor = (where: ReturnType<typeof sql>) =>
    db.all<LineRow>(sql`SELECT r.dish_id, r.plan_key, r.role, i.name AS ing_name, r.grams_s, r.grams_m, r.grams_l,
        i.kcal, i.protein, i.carbs, i.fat, i.fibre, i.buy_per_kg, i.yield
      FROM recipe_lines r JOIN ingredients i ON i.id = r.ingredient_id
      WHERE r.organization_id = ${org} AND ${where} ORDER BY r.plan_key, r.sort_order`);

  // Only the plans the dish is offered to: every dish carries recipe lines for all four.
  const byPlan = (rows: LineRow[], dishId: string, tier: Tier, offered: string) => {
    const out: Record<string, Totals> = {};
    const plans = JSON.parse(offered) as string[];
    for (const p of plans) out[p] = totals(rows.filter((r) => r.dish_id === dishId && r.plan_key === p).map(asLine), tier);
    return out;
  };

  return {
    async plans(): Promise<PlanRow[]> {
      const rows = await db.all<Record<string, number | string | null>>(sql`SELECT * FROM plans WHERE organization_id = ${org} AND active = 1 ORDER BY sort_order`);
      return rows.map((r) => ({
        key: String(r.key),
        name: String(r.name),
        description: r.description as string | null,
        vegOnly: Boolean(r.veg_only),
        kcal: { S: Number(r.kcal_s), M: Number(r.kcal_m), L: Number(r.kcal_l) },
        protein: { S: r.protein_s as number | null, M: r.protein_m as number | null, L: r.protein_l as number | null },
        priceAed: { S: Number(r.price_s) / 100, M: Number(r.price_m) / 100, L: Number(r.price_l) / 100 },
      }));
    },

    async ingredients(): Promise<IngredientRow[]> {
      const rows = await db.all<Record<string, number | string | null>>(sql`SELECT i.*, (SELECT count(DISTINCT dish_id) FROM recipe_lines r WHERE r.ingredient_id = i.id) AS used_in
        FROM ingredients i WHERE i.organization_id = ${org} ORDER BY i."group", i.name`);
      return rows.map((r) => ({
        id: String(r.id),
        key: String(r.key),
        name: String(r.name),
        group: String(r.group),
        veg: Boolean(r.veg),
        per100g: { kcal: Number(r.kcal) / 10, protein: Number(r.protein) / 10, carbs: Number(r.carbs) / 10, fat: Number(r.fat) / 10, fibre: Number(r.fibre) / 10 },
        buyAedPerKg: Number(r.buy_per_kg) / 100,
        yieldPct: Number(r.yield) / 10,
        costPer100g: costPer100gServed({ buyPerKg: Number(r.buy_per_kg), yield: Number(r.yield) }),
        usedIn: Number(r.used_in),
      }));
    },

    /** One day of the 14-day cycle, grouped by meal slot, with each dish's totals per plan at a tier. */
    async day(cycleDay: number, tier: Tier) {
      const dishes = await db.all<{ id: string; code: string; slot: string; option: string; name: string; veg: number; region: string | null; description: string | null; offered_to: string }>(
        sql`SELECT id, code, slot, option, name, veg, region, description, offered_to FROM dishes WHERE organization_id = ${org} AND cycle_day = ${cycleDay} AND active = 1 ORDER BY option`,
      );
      const lines = await linesFor(sql`r.dish_id IN (SELECT id FROM dishes WHERE organization_id = ${org} AND cycle_day = ${cycleDay})`);
      return SLOTS.map((s) => ({
        ...s,
        dishes: dishes
          .filter((d) => d.slot === s.code)
          .map((d): DishRow => ({ id: d.id, code: d.code, option: d.option, name: d.name, veg: Boolean(d.veg), region: d.region, description: d.description, byPlan: byPlan(lines, d.id, tier, d.offered_to) })),
      }));
    },

    async dish(code: string, tier: Tier): Promise<DishDetail | null> {
      const [d] = await db.all<{ id: string; code: string; cycle_day: number; slot: string; option: string; name: string; veg: number; region: string | null; description: string | null; offered_to: string }>(
        sql`SELECT * FROM dishes WHERE organization_id = ${org} AND code = ${code}`,
      );
      if (!d) return null;
      const lines = await linesFor(sql`r.dish_id = ${d.id}`);
      return {
        id: d.id,
        code: d.code,
        cycleDay: d.cycle_day,
        slot: d.slot,
        option: d.option,
        name: d.name,
        veg: Boolean(d.veg),
        region: d.region,
        description: d.description,
        byPlan: byPlan(lines, d.id, tier, d.offered_to),
        lines: lines.map((l) => ({ planKey: l.plan_key, role: l.role, ingredient: l.ing_name, gramsS: l.grams_s / 10, gramsM: l.grams_m / 10, gramsL: l.grams_l / 10 })),
      };
    },

    async updateIngredient(input: { id: string; buyAedPerKg: number; yieldPct: number }, actor: Actor): Promise<KitchenResult> {
      const fils = Math.round(input.buyAedPerKg * 100);
      const yieldX1000 = Math.round(input.yieldPct * 10);
      if (fils < 0 || yieldX1000 <= 0) return { ok: false, code: "invalid" };
      const [upd] = await atomic(db, () => [
        sql`UPDATE ingredients SET buy_per_kg = ${fils}, yield = ${yieldX1000}, updated_at = ${Date.now()}, updated_by = ${actor.userId}
          WHERE id = ${input.id} AND organization_id = ${org}`,
        {
          onlyIfPreviousChanged: 1 as const,
          query: sql`INSERT INTO audit_log (id, created_at, created_by, organization_id, action, actor_id, target, data)
            SELECT ${newId("aud")}, ${Date.now()}, ${actor.userId}, ${org}, 'ingredient.update', ${actor.userId}, ${input.id}, ${JSON.stringify({ buyPerKg: fils, yield: yieldX1000 })}`,
        },
      ]);
      return (upd as { meta?: { changes?: number } })?.meta?.changes === 1 ? { ok: true } : { ok: false, code: "not_found" };
    },
  };
}
