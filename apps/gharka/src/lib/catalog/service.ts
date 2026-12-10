import { atomic, newId } from "@foundry/database";
import { sql } from "drizzle-orm";
import { customAlphabet } from "nanoid";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";
import { calorieRange, type Line, servingsOf, totals } from "../kitchen/nutrition";
import { SLOTS, tierFactors } from "../kitchen/service";
import { type MealsId, type PortionId, TIER_OF } from "../plan-builder";
import type { CreateDishInput, DishPlansInput, RecipeInput, UpdateDishInput, UpdateMealSizeInput } from "./schemas";
import { vegCheck, type VegReason } from "./veg";

export type MealSizeRow = {
  id: string;
  planKey: string;
  planName: string;
  tier: "S" | "M" | "L";
  meals: MealsId;
  name: string;
  priceAed: number;
  active: boolean;
  kcalMin: number;
  kcalMax: number;
  items: { id: string; category: string; label: string; gu: number }[];
};
export type CatalogDishRow = { id: string; code: string; name: string; category: string | null; veg: boolean; cycleDay: number; active: boolean; planKeys: string[] };
type Refusal = { ok: false; code: "invalid" | "not_found" | "no_recipe" | VegReason };
export type CatalogResult = { ok: true } | Refusal;

const invalid = { ok: false, code: "invalid" } as const;
const notFound = { ok: false, code: "not_found" } as const;
const suffix = customAlphabet("ABCDEFGHJKLMNPQRSTUVWXYZ23456789", 6);
const appCode = () => `APP-${suffix()}`;
const changed = (r: unknown) => (r as { meta?: { changes?: number } })?.meta?.changes === 1;

// Dishes, recipes and meal sizes, bound to one organisation. Every write is audited in its own batch.
export function createCatalogService(db: CrmDb, org: string, newCode: () => string = appCode) {
  const audit = (actor: Actor, action: string, target: string, data: object) => {
    const at = Date.now();
    return sql`INSERT INTO audit_log (id, created_at, created_by, organization_id, action, actor_id, target, data)
      SELECT ${newId("aud")}, ${at}, ${actor.userId}, ${org}, ${action}, ${actor.userId}, ${target}, ${JSON.stringify(data)}`;
  };
  const dishOf = async (id: string) => (await db.all<{ veg: number }>(sql`SELECT veg FROM dishes WHERE id = ${id} AND organization_id = ${org}`))[0];
  const plans = () => db.all<{ id: string; key: string; veg_only: number }>(sql`SELECT id, key, veg_only FROM plans WHERE organization_id = ${org}`);
  // The old offeredTo column says what dish_plans says.
  const syncOfferedTo = (dishId: string, actor: Actor) =>
    sql`UPDATE dishes SET offered_to = (SELECT json_group_array(p.key) FROM dish_plans l JOIN plans p ON p.id = l.plan_id WHERE l.dish_id = ${dishId} AND l.organization_id = ${org}),
        updated_at = ${Date.now()}, updated_by = ${actor.userId}
      WHERE id = ${dishId} AND organization_id = ${org}`;

  /** Calories of one serving of each active dish, by plan and category. */
  const dishKcal = async () => {
    const rows = await db.all<{ plan_id: string; category: string; dish_id: string; grams_m: number | null; kcal: number | null }>(
      sql`SELECT l.plan_id, d.category, d.id AS dish_id, r.grams_m, i.kcal FROM dish_plans l
        JOIN dishes d ON d.id = l.dish_id AND d.active = 1
        JOIN plans p ON p.id = l.plan_id
        LEFT JOIN recipe_lines r ON r.dish_id = d.id AND r.plan_key = p.key
        LEFT JOIN ingredients i ON i.id = r.ingredient_id
        WHERE l.organization_id = ${org}`,
    );
    const dishes = new Map<string, { slot: string; lines: Line[] }>();
    for (const r of rows) {
      const key = `${r.plan_id}|${r.dish_id}`;
      const dish = dishes.get(key) ?? { slot: `${r.plan_id}|${r.category}`, lines: [] };
      // Only kcal is read from these totals.
      if (r.grams_m !== null) dish.lines.push({ gramsM: r.grams_m, ingredient: { kcal: r.kcal ?? 0, protein: 0, carbs: 0, fat: 0, fibre: 0, buyPerKg: 0, yield: 1000 } });
      dishes.set(key, dish);
    }
    const out = new Map<string, number[]>();
    for (const d of dishes.values()) out.set(d.slot, [...(out.get(d.slot) ?? []), totals(d.lines).kcal]);
    return out;
  };

  return {
    async mealSizes(): Promise<MealSizeRow[]> {
      const [sizes, items, kcal] = await Promise.all([
        db.all<{ id: string; plan_id: string; plan_key: string; plan_name: string; tier: PortionId; meals: MealsId; name: string; base_price: number; active: number }>(
          sql`SELECT m.id, m.plan_id, p.key AS plan_key, p.name AS plan_name, m.tier, m.composition_key AS meals, m.name, m.base_price, m.active
            FROM meal_sizes m JOIN plans p ON p.id = m.plan_id
            WHERE m.organization_id = ${org} AND m.custom = 0
            ORDER BY p.sort_order, CASE m.tier WHEN 'small' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, m.rowid`,
        ),
        db.all<{ id: string; meal_size_id: string; category: string; name: string; label: string | null; tu_amount: number; tu_unit_size: number }>(
          sql`SELECT i.id, i.meal_size_id, i.category, i.name, i.label, i.tu_amount, c.tu_unit_size FROM meal_size_items i
            JOIN dish_categories c ON c.organization_id = i.organization_id AND c.key = i.category
            WHERE i.organization_id = ${org} ORDER BY i.sort_order`,
        ),
        dishKcal(),
      ]);
      return sizes.map((s) => {
        const own = items.filter((i) => i.meal_size_id === s.id);
        const [kcalMin, kcalMax] = calorieRange(own.map((i) => ({ servings: servingsOf(i.tu_amount, i.tu_unit_size), kcal: kcal.get(`${s.plan_id}|${i.category}`) ?? [] })));
        return {
          id: s.id,
          planKey: s.plan_key,
          planName: s.plan_name,
          tier: TIER_OF[s.tier],
          meals: s.meals,
          name: s.name,
          priceAed: s.base_price / 100,
          active: Boolean(s.active),
          kcalMin,
          kcalMax,
          items: own.map((i) => ({ id: i.id, category: i.category, label: i.label ?? i.name, gu: i.tu_amount / 100 })),
        };
      });
    },

    async updateMealSize(input: UpdateMealSizeInput, actor: Actor): Promise<CatalogResult> {
      const [size] = await db.all<{ tier: PortionId; meals: string | null }>(
        sql`SELECT tier, composition_key AS meals FROM meal_sizes WHERE id = ${input.id} AND organization_id = ${org}`,
      );
      if (!size) return notFound;
      const own = await db.all<{ id: string }>(sql`SELECT id FROM meal_size_items WHERE meal_size_id = ${input.id} AND organization_id = ${org}`);
      if (input.items.some((i) => !own.some((o) => o.id === i.id))) return invalid;
      const fils = Math.round(input.priceAed * 100);
      const at = Date.now();
      const column = sql.identifier(`price_${TIER_OF[size.tier].toLowerCase()}`);
      const [upd] = await atomic(db, () => [
        sql`UPDATE meal_sizes SET base_price = ${fils}, active = ${input.active ? 1 : 0}, updated_at = ${at}, updated_by = ${actor.userId}
          WHERE id = ${input.id} AND organization_id = ${org}`,
        { onlyIfPreviousChanged: 1 as const, query: audit(actor, "meal_size.update", input.id, { basePrice: fils, active: input.active, items: input.items }) },
        ...input.items.map(
          (i) => sql`UPDATE meal_size_items SET tu_amount = ${Math.round(i.gu * 100)}, updated_at = ${at}, updated_by = ${actor.userId}
            WHERE id = ${i.id} AND meal_size_id = ${input.id} AND organization_id = ${org}`,
        ),
        // The public pages still read the plan's price column, which is the full day.
        ...(size.meals === "full"
          ? [
              sql`UPDATE plans SET ${column} = ${fils}, updated_at = ${at}, updated_by = ${actor.userId}
                WHERE organization_id = ${org} AND id = (SELECT plan_id FROM meal_sizes WHERE id = ${input.id} AND organization_id = ${org})`,
            ]
          : []),
      ]);
      return changed(upd) ? { ok: true } : notFound;
    },

    async dishes(): Promise<CatalogDishRow[]> {
      const [rows, links] = await Promise.all([
        db.all<{ id: string; code: string; name: string; category: string | null; veg: number; cycle_day: number; active: number }>(
          sql`SELECT id, code, name, category, veg, cycle_day, active FROM dishes WHERE organization_id = ${org} ORDER BY cycle_day, code`,
        ),
        db.all<{ dish_id: string; key: string }>(
          sql`SELECT l.dish_id, p.key FROM dish_plans l JOIN plans p ON p.id = l.plan_id WHERE l.organization_id = ${org} ORDER BY p.sort_order`,
        ),
      ]);
      const keys = new Map<string, string[]>();
      for (const l of links) keys.set(l.dish_id, [...(keys.get(l.dish_id) ?? []), l.key]);
      return rows.map((r) => ({ id: r.id, code: r.code, name: r.name, category: r.category, veg: Boolean(r.veg), cycleDay: r.cycle_day, active: Boolean(r.active), planKeys: keys.get(r.id) ?? [] }));
    },

    /** A dish made in the app: outside the 14-day cycle, and on no plan until it has a recipe. */
    async createDish(input: CreateDishInput, actor: Actor): Promise<{ ok: true; id: string; code: string } | Refusal> {
      const slot = SLOTS.find((s) => s.key === input.category)?.code;
      if (!slot) return invalid;
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const id = newId("dsh");
        const code = newCode();
        const at = Date.now();
        const [inserted] = await atomic(db, () => [
          sql`INSERT INTO dishes (id, created_at, created_by, updated_at, updated_by, organization_id, code, cycle_day, slot, category, option, name, veg, region, description, image)
            VALUES (${id}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${code}, 0, ${slot}, ${input.category}, '', ${input.name}, ${input.veg ? 1 : 0},
              ${input.region || null}, ${input.description || null}, ${input.image ?? null})
            ON CONFLICT(organization_id, code) DO NOTHING`,
          { onlyIfPreviousChanged: 1 as const, query: audit(actor, "dish.create", id, { ...input, code }) },
        ]);
        if (changed(inserted)) return { ok: true, id, code };
      }
      throw new Error("no free dish code");
    },

    async updateDish(input: UpdateDishInput, actor: Actor): Promise<CatalogResult> {
      if (!(await dishOf(input.id))) return notFound;
      const slot = SLOTS.find((s) => s.key === input.category)?.code;
      if (!slot) return invalid;
      const [used, vegPlans] = await Promise.all([
        db.all<{ veg: number }>(sql`SELECT DISTINCT i.veg FROM recipe_lines r JOIN ingredients i ON i.id = r.ingredient_id
          WHERE r.dish_id = ${input.id} AND r.organization_id = ${org}`),
        db.all<{ id: string }>(sql`SELECT p.id FROM dish_plans l JOIN plans p ON p.id = l.plan_id
          WHERE l.dish_id = ${input.id} AND l.organization_id = ${org} AND p.veg_only = 1`),
      ]);
      const check = vegCheck(vegPlans.length > 0, input.veg, used.map((i) => ({ veg: Boolean(i.veg) })));
      if (!check.ok) return { ok: false, code: check.reason };
      const [upd] = await atomic(db, () => [
        sql`UPDATE dishes SET name = ${input.name}, category = ${input.category}, slot = ${slot}, veg = ${input.veg ? 1 : 0}, region = ${input.region || null},
            description = ${input.description || null}, image = ${input.image ?? null}, active = ${input.active ? 1 : 0}, updated_at = ${Date.now()}, updated_by = ${actor.userId}
          WHERE id = ${input.id} AND organization_id = ${org}`,
        { onlyIfPreviousChanged: 1 as const, query: audit(actor, "dish.update", input.id, input) },
      ]);
      return changed(upd) ? { ok: true } : notFound;
    },

    async setDishPlans(input: DishPlansInput, actor: Actor): Promise<CatalogResult> {
      const dish = await dishOf(input.dishId);
      if (!dish) return notFound;
      const [all, lines] = await Promise.all([
        plans(),
        db.all<{ plan_key: string; veg: number }>(sql`SELECT r.plan_key, i.veg FROM recipe_lines r JOIN ingredients i ON i.id = r.ingredient_id
          WHERE r.dish_id = ${input.dishId} AND r.organization_id = ${org}`),
      ]);
      const chosen: typeof all = [];
      for (const key of new Set(input.planKeys)) {
        const plan = all.find((p) => p.key === key);
        if (!plan) return invalid;
        const used = lines.filter((l) => l.plan_key === key);
        if (!used.length) return { ok: false, code: "no_recipe" };
        const check = vegCheck(Boolean(plan.veg_only), Boolean(dish.veg), used.map((l) => ({ veg: Boolean(l.veg) })));
        if (!check.ok) return { ok: false, code: check.reason };
        chosen.push(plan);
      }
      const at = Date.now();
      await atomic(db, () => [
        sql`DELETE FROM dish_plans WHERE dish_id = ${input.dishId} AND organization_id = ${org}`,
        ...chosen.map(
          (p) => sql`INSERT INTO dish_plans (id, created_at, created_by, updated_at, updated_by, organization_id, dish_id, plan_id)
            VALUES (${newId("dpl")}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${input.dishId}, ${p.id})`,
        ),
        syncOfferedTo(input.dishId, actor),
        audit(actor, "dish.update", input.dishId, { planKeys: chosen.map((p) => p.key) }),
      ]);
      return { ok: true };
    },

    /** Replaces a dish's lines for one plan. No lines takes the dish off that plan. */
    async saveRecipe(input: RecipeInput, actor: Actor): Promise<CatalogResult> {
      const dish = await dishOf(input.dishId);
      if (!dish) return notFound;
      const [all, ingredients, factors] = await Promise.all([
        plans(),
        db.all<{ id: string; veg: number }>(sql`SELECT id, veg FROM ingredients WHERE organization_id = ${org}`),
        tierFactors(db, org),
      ]);
      const plan = all.find((p) => p.key === input.planKey);
      const veg = new Map(ingredients.map((i) => [i.id, Boolean(i.veg)]));
      if (!plan || input.lines.some((l) => !veg.has(l.ingredientId))) return invalid;
      // The plan rule is checked when the plan is linked: every dish keeps lines for plans it is not offered to.
      const check = vegCheck(false, Boolean(dish.veg), input.lines.map((l) => ({ veg: veg.get(l.ingredientId)! })));
      if (!check.ok) return { ok: false, code: check.reason };
      const at = Date.now();
      await atomic(db, () => [
        sql`DELETE FROM recipe_lines WHERE dish_id = ${input.dishId} AND plan_key = ${plan.key} AND organization_id = ${org}`,
        ...input.lines.map((l, i) => {
          const grams = Math.round(l.grams * 10);
          // Small and Large are stored for the record only; portions are worked out from the Medium grams.
          return sql`INSERT INTO recipe_lines (id, created_at, created_by, updated_at, updated_by, organization_id, dish_id, plan_key, role, ingredient_id, grams_s, grams_m, grams_l, sort_order)
            VALUES (${newId("rcl")}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${input.dishId}, ${plan.key}, ${l.role}, ${l.ingredientId},
              ${Math.round(grams * factors.S)}, ${grams}, ${Math.round(grams * factors.L)}, ${i + 1})`;
        }),
        ...(input.lines.length
          ? []
          : [sql`DELETE FROM dish_plans WHERE dish_id = ${input.dishId} AND plan_id = ${plan.id} AND organization_id = ${org}`, syncOfferedTo(input.dishId, actor)]),
        audit(actor, "recipe.update", input.dishId, { planKey: plan.key, lines: input.lines }),
      ]);
      return { ok: true };
    },
  };
}
