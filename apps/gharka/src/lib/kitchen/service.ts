import { atomic, newId } from "@foundry/database";
import { type SQL, sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";
import { vegCheck, type VegReason } from "../catalog/veg";
import { createOrderService } from "../orders/service";
import { defaultSize } from "../portion-sizes/pick";
import { createPortionSizeService, type PortionSize } from "../portion-sizes/service";
import { lineShares, macroSplit, median, MIN_PEERS, planWarnings, type Warning } from "./dish-insight";
import { costPer100gServed, type Line, portionGrams, round, servingsOf, totals, type Totals } from "./nutrition";
import type { IngredientInput } from "./schemas";

export const SLOTS = [
  { code: "BF", key: "breakfast", label: "Breakfast" },
  { code: "S1", key: "mid_morning", label: "Mid-morning" },
  { code: "LN", key: "lunch", label: "Lunch" },
  { code: "S2", key: "evening_snack", label: "Evening snack" },
  { code: "DN", key: "dinner", label: "Dinner" },
] as const;

export type CategoryOption = { key: string; code: string; label: string; active: boolean };

/** The five meals under their dish_categories label, in the kitchen's order. A meal with no row yet keeps the SLOTS label. */
export async function categoryOptions(db: CrmDb, org: string): Promise<CategoryOption[]> {
  const rows = await db.all<{ key: string; label: string; enabled: number; sort_order: number }>(
    sql`SELECT key, label, enabled, sort_order FROM dish_categories WHERE organization_id = ${org}`,
  );
  return SLOTS.map((s, i) => {
    const row = rows.find((r) => r.key === s.key);
    return { at: row?.sort_order ?? i, option: { key: s.key, code: s.code, label: row?.label ?? s.label, active: row ? Boolean(row.enabled) : true } };
  })
    .sort((a, b) => a.at - b.at)
    .map((c) => c.option);
}

/** What a recipe line may use: ingredients in use, and retired ones the recipe already has. */
export const pickableIngredients = <T extends { id: string; active: boolean }>(all: T[], inRecipe: string[]) =>
  all.filter((i) => i.active || inRecipe.includes(i.id));

export type PlanRow = {
  key: string;
  name: string;
  description: string | null;
  vegOnly: boolean;
  /** Ticked on the plan and switched on. priceAed is what the full-day meal size costs, null when none is sold. */
  sizes: { key: string; name: string; priceAed: number | null }[];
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
  menuWording: string | null;
  usedIn: number;
  active: boolean;
};
export type DishRow = { id: string; code: string; option: string; name: string; veg: boolean; region: string | null; description: string | null; byPlan: Record<string, Totals> };
/** One plan's recipe at the chosen size: totals, the protein/carb/fat calorie split, the median kcal of the other dishes of the same meal on this plan, and what looks wrong. */
export type PlanBreakdown = { totals: Totals; split: { protein: number; carbs: number; fat: number }; peerMedian: number | null; warnings: Warning[] };
export type DishDetail = DishRow & {
  /** The portion size every number on the page is at. */
  size: string;
  cycleDay: number;
  slot: string;
  category: string | null;
  image: string | null;
  active: boolean;
  planKeys: string[];
  /** kcal and share (whole percent of the plan's calories) are at `size`. */
  lines: { planKey: string; role: string; ingredientId: string; ingredient: string; base: number; grams: Record<string, number>; kcal: number; share: number }[];
  breakdown: Record<string, PlanBreakdown>;
};
export type KitchenResult = { ok: true } | { ok: false; code: "invalid" | "not_found" | VegReason };

type LineRow = { dish_id: string; plan_key: string; role: string; ingredient_id: string; ing_name: string; grams_m: number } & Record<
  "kcal" | "protein" | "carbs" | "fat" | "fibre" | "buy_per_kg" | "yield",
  number
>;

const asLine = (r: LineRow): Line => ({
  gramsM: r.grams_m,
  ingredient: { kcal: r.kcal, protein: r.protein, carbs: r.carbs, fat: r.fat, fibre: r.fibre, buyPerKg: r.buy_per_kg, yield: r.yield },
});

/** The asked size when it is among the active ones, else the default. */
export const resolveSize = (sizes: PortionSize[], key?: string) => (sizes.find((s) => s.key === key) ?? defaultSize(sizes))?.key ?? "";

const stored = (i: IngredientInput) => ({
  name: i.name,
  group: i.group,
  veg: i.veg ? 1 : 0,
  kcal: Math.round(i.per100g.kcal * 10),
  protein: Math.round(i.per100g.protein * 10),
  carbs: Math.round(i.per100g.carbs * 10),
  fat: Math.round(i.per100g.fat * 10),
  fibre: Math.round(i.per100g.fibre * 10),
  buyPerKg: Math.round(i.buyAedPerKg * 100),
  yield: Math.round(i.yieldPct * 10),
  menuWording: i.menuWording || null,
});

// The kitchen tables, bound to one organisation. Nutrition and cost are computed here from recipe lines.
export function createKitchenService(db: CrmDb, org: string) {
  const linesFor = (where: ReturnType<typeof sql>) =>
    db.all<LineRow>(sql`SELECT r.dish_id, r.plan_key, r.role, r.ingredient_id, i.name AS ing_name, r.grams_m,
        i.kcal, i.protein, i.carbs, i.fat, i.fibre, i.buy_per_kg, i.yield
      FROM recipe_lines r JOIN ingredients i ON i.id = r.ingredient_id
      WHERE r.organization_id = ${org} AND ${where} ORDER BY r.plan_key, r.sort_order`);

  // A size's portions are those of its full-day meal size; without one, its scale.
  const portions = async () => {
    const [rows, listed] = await Promise.all([
      db.all<{ tier: string; plan_key: string; category: string; tu_amount: number; tu_unit_size: number }>(
        sql`SELECT m.tier, p.key AS plan_key, i.category, i.tu_amount, c.tu_unit_size FROM meal_sizes m
          JOIN plans p ON p.id = m.plan_id
          JOIN meal_size_items i ON i.meal_size_id = m.id
          JOIN dish_categories c ON c.organization_id = m.organization_id AND c.key = i.category
          WHERE m.organization_id = ${org} AND m.composition_key = 'full'`,
      ),
      createPortionSizeService(db, org).list(),
    ]);
    const sized = new Map(rows.map((r) => [`${r.tier}|${r.plan_key}|${r.category}`, r]));
    const scale = new Map(listed.map((s) => [s.key, s.scale / 100]));
    const meal = (key: string, plan: string, category: string | null) => sized.get(`${key}|${plan}|${category}`);
    return {
      active: listed.filter((s) => s.active),
      servings(key: string, plan: string, category: string | null) {
        const s = meal(key, plan, category);
        return s ? servingsOf(s.tu_amount, s.tu_unit_size) : (scale.get(key) ?? 1);
      },
      grams(base: number, key: string, plan: string, category: string | null) {
        const s = meal(key, plan, category);
        return round(s ? portionGrams(base, s.tu_amount, s.tu_unit_size) : base * (scale.get(key) ?? 1), 1);
      },
    };
  };
  type Portions = Awaited<ReturnType<typeof portions>>;

  // Which plans get each dish, in plan order.
  const planLinks = async (where: SQL) => {
    const rows = await db.all<{ dish_id: string; key: string }>(sql`SELECT l.dish_id, p.key FROM dish_plans l
      JOIN plans p ON p.id = l.plan_id AND p.organization_id = l.organization_id
      WHERE l.organization_id = ${org} AND ${where} ORDER BY p.sort_order`);
    const out = new Map<string, string[]>();
    for (const r of rows) out.set(r.dish_id, [...(out.get(r.dish_id) ?? []), r.key]);
    return out;
  };

  // Only the plans the dish is offered to: every dish carries recipe lines for all four.
  const byPlan = (rows: LineRow[], p: Portions, dish: { id: string; category: string | null }, size: string, plans: string[]) => {
    const out: Record<string, Totals> = {};
    for (const plan of plans) out[plan] = totals(rows.filter((r) => r.dish_id === dish.id && r.plan_key === plan).map(asLine), p.servings(size, plan, dish.category));
    return out;
  };

  return {
    async plans(): Promise<PlanRow[]> {
      const [rows, sellable, ticked] = await Promise.all([
        db.all<Record<string, number | string | null>>(sql`SELECT * FROM plans WHERE organization_id = ${org} AND active = 1 ORDER BY sort_order`),
        createOrderService(db, org).mealSizes(),
        db.all<{ plan_id: string; key: string; name: string }>(sql`SELECT s.plan_id, z.key, z.name FROM plan_sizes s
          JOIN portion_sizes z ON z.organization_id = s.organization_id AND z.key = s.size_key AND z.active = 1
          WHERE s.organization_id = ${org} ORDER BY z.sort_order, z.rowid`),
      ]);
      return rows.map((r) => ({
        key: String(r.key),
        name: String(r.name),
        description: r.description as string | null,
        vegOnly: Boolean(r.veg_only),
        sizes: ticked
          .filter((t) => t.plan_id === r.id)
          .map(({ key, name }) => ({
            key,
            name,
            priceAed: sellable.find((s) => s.planKey === r.key && s.tier === key && s.meals === "full")?.priceAed ?? null,
          })),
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
        menuWording: r.menu_wording as string | null,
        usedIn: Number(r.used_in),
        active: Boolean(r.active),
      }));
    },

    /** One day of the menu cycle, grouped by meal slot, with each dish's totals per plan at a size. */
    async day(cycleDay: number, size?: string) {
      const dishes = await db.all<{ id: string; code: string; category: string | null; option: string; name: string; veg: number; region: string | null; description: string | null }>(
        sql`SELECT id, code, category, option, name, veg, region, description FROM dishes WHERE organization_id = ${org} AND cycle_day = ${cycleDay} AND active = 1 ORDER BY option`,
      );
      const ofDay = sql`IN (SELECT id FROM dishes WHERE organization_id = ${org} AND cycle_day = ${cycleDay})`;
      const [lines, p, links, categories] = await Promise.all([linesFor(sql`r.dish_id ${ofDay}`), portions(), planLinks(sql`l.dish_id ${ofDay}`), categoryOptions(db, org)]);
      const key = resolveSize(p.active, size);
      return SLOTS.map((s) => ({
        ...s,
        label: categories.find((c) => c.key === s.key)?.label ?? s.label,
        dishes: dishes
          .filter((d) => d.category === s.key)
          .map((d): DishRow => ({ id: d.id, code: d.code, option: d.option, name: d.name, veg: Boolean(d.veg), region: d.region, description: d.description, byPlan: byPlan(lines, p, d, key, links.get(d.id) ?? []) })),
      }));
    },

    async dish(code: string, asked?: string): Promise<DishDetail | null> {
      const [d] = await db.all<{ id: string; code: string; cycle_day: number; slot: string; category: string | null; option: string; name: string; veg: number; region: string | null; description: string | null; image: string | null; active: number }>(
        sql`SELECT * FROM dishes WHERE organization_id = ${org} AND code = ${code}`,
      );
      if (!d) return null;
      // Peers: the other dishes in use for the same meal, org scoped; one more lines query, no per-dish reads.
      const peerIds = d.category ? sql`IN (SELECT id FROM dishes WHERE organization_id = ${org} AND category = ${d.category} AND active = 1 AND id <> ${d.id})` : null;
      const [lines, p, links, plans, categories, peerLines, peerLinks] = await Promise.all([
        linesFor(sql`r.dish_id = ${d.id}`),
        portions(),
        planLinks(sql`l.dish_id = ${d.id}`),
        db.all<{ key: string; name: string }>(sql`SELECT key, name FROM plans WHERE organization_id = ${org} AND active = 1 ORDER BY sort_order`),
        categoryOptions(db, org),
        peerIds ? linesFor(sql`r.dish_id ${peerIds}`) : Promise.resolve([] as LineRow[]),
        peerIds ? planLinks(sql`l.dish_id ${peerIds}`) : Promise.resolve(new Map<string, string[]>()),
      ]);
      const planKeys = links.get(d.id) ?? [];
      const size = resolveSize(p.active, asked);
      const mealLabel = categories.find((c) => c.key === d.category)?.label ?? "same-meal";

      const detailLines = lines.map((l) => {
        const base = l.grams_m / 10;
        const grams = Object.fromEntries(p.active.map((s) => [s.key, p.grams(base, s.key, l.plan_key, d.category)]));
        return { planKey: l.plan_key, role: l.role, ingredientId: l.ingredient_id, ingredient: l.ing_name, base, grams, kcal: totals([asLine(l)], p.servings(size, l.plan_key, d.category)).kcal, share: 0 };
      });
      const breakdown: Record<string, PlanBreakdown> = {};
      for (const plan of plans) {
        const own = detailLines.filter((l) => l.planKey === plan.key);
        const shares = lineShares(own.map((l) => l.kcal));
        own.forEach((l, i) => (l.share = shares[i]));
        const t = totals(lines.filter((l) => l.plan_key === plan.key).map(asLine), p.servings(size, plan.key, d.category));
        const peerKcals = [...peerLinks]
          .filter(([, keys]) => keys.includes(plan.key))
          .map(([id]) => peerLines.filter((l) => l.dish_id === id && l.plan_key === plan.key))
          .filter((rows) => rows.length)
          .map((rows) => totals(rows.map(asLine), p.servings(size, plan.key, d.category)).kcal);
        const peerMedian = peerKcals.length >= MIN_PEERS ? median(peerKcals) : null;
        breakdown[plan.key] = {
          totals: t,
          split: macroSplit(t),
          peerMedian,
          warnings: planWarnings({ planName: plan.name, mealLabel, offered: planKeys.includes(plan.key), lines: own, kcal: t.kcal, peerMedian }),
        };
      }
      return {
        id: d.id,
        code: d.code,
        size,
        cycleDay: d.cycle_day,
        slot: SLOTS.find((s) => s.key === d.category)?.code ?? d.slot,
        category: d.category,
        image: d.image,
        active: Boolean(d.active),
        planKeys,
        option: d.option,
        name: d.name,
        veg: Boolean(d.veg),
        region: d.region,
        description: d.description,
        byPlan: byPlan(lines, p, d, size, planKeys),
        lines: detailLines,
        breakdown,
      };
    },

    async createIngredient(input: IngredientInput, actor: Actor): Promise<{ ok: true; id: string }> {
      // The workbook's keys are lower_case_words.
      const base = input.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 56) || "ingredient";
      const v = stored(input);
      // Two creates at once can pick the same key: the loser reads again and takes the next number.
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const taken = new Set((await db.all<{ key: string }>(sql`SELECT key FROM ingredients WHERE organization_id = ${org}`)).map((r) => r.key));
        let key = base;
        for (let n = 2; taken.has(key); n += 1) key = `${base}_${n}`;
        const id = newId("ing");
        const at = Date.now();
        const [inserted] = await atomic(db, () => [
          sql`INSERT INTO ingredients (id, created_at, created_by, updated_at, updated_by, organization_id, key, name, "group", veg, kcal, protein, carbs, fat, fibre, buy_per_kg, yield, menu_wording)
            VALUES (${id}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${key}, ${v.name}, ${v.group}, ${v.veg}, ${v.kcal}, ${v.protein}, ${v.carbs}, ${v.fat}, ${v.fibre}, ${v.buyPerKg}, ${v.yield}, ${v.menuWording})
            ON CONFLICT(organization_id, key) DO NOTHING`,
          {
            onlyIfPreviousChanged: 1 as const,
            query: sql`INSERT INTO audit_log (id, created_at, created_by, organization_id, action, actor_id, target, data)
              SELECT ${newId("aud")}, ${at}, ${actor.userId}, ${org}, 'ingredient.create', ${actor.userId}, ${id}, ${JSON.stringify({ key, ...v })}`,
          },
        ]);
        if ((inserted as { meta?: { changes?: number } })?.meta?.changes === 1) return { ok: true, id };
      }
      throw new Error("no free ingredient key");
    },

    async editIngredient(input: IngredientInput & { id: string }, actor: Actor): Promise<KitchenResult> {
      const [used] = await db.all<{ x: number }>(sql`SELECT 1 AS x FROM recipe_lines r JOIN dishes d ON d.id = r.dish_id
        WHERE r.organization_id = ${org} AND r.ingredient_id = ${input.id} AND d.veg = 1 LIMIT 1`);
      const check = vegCheck(false, Boolean(used), [input]);
      if (!check.ok) return { ok: false, code: check.reason };
      const at = Date.now();
      const v = stored(input);
      const [upd] = await atomic(db, () => [
        sql`UPDATE ingredients SET name = ${v.name}, "group" = ${v.group}, veg = ${v.veg}, kcal = ${v.kcal}, protein = ${v.protein}, carbs = ${v.carbs}, fat = ${v.fat},
            fibre = ${v.fibre}, buy_per_kg = ${v.buyPerKg}, yield = ${v.yield}, menu_wording = ${v.menuWording}, updated_at = ${at}, updated_by = ${actor.userId}
          WHERE id = ${input.id} AND organization_id = ${org}`,
        {
          onlyIfPreviousChanged: 1 as const,
          query: sql`INSERT INTO audit_log (id, created_at, created_by, organization_id, action, actor_id, target, data)
            SELECT ${newId("aud")}, ${at}, ${actor.userId}, ${org}, 'ingredient.update', ${actor.userId}, ${input.id}, ${JSON.stringify(v)}`,
        },
      ]);
      return (upd as { meta?: { changes?: number } })?.meta?.changes === 1 ? { ok: true } : { ok: false, code: "not_found" };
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
