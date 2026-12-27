import { itemTimeIds } from "./item-time";
import { PLANS as BUILT_IN_PLANS } from "../../components/home/content";
import type { Dishless, SaleNeed } from "./plan-sale";
import { atomic, newId } from "@foundry/database";
import { type SQL, sql } from "drizzle-orm";
import { customAlphabet } from "nanoid";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";
import { calorieRange, type Line, servingsOf, totals } from "../kitchen/nutrition";
import { categoryOptions } from "../kitchen/service";
import { type DishRecipes, recipeSummary } from "./dish-recipes";
import { createMealTimeService } from "../meal-times/service";
import { menuCycle, pickRule } from "../kitchen/settings";
import { pickPrice, saleHint, validPicks } from "../orders/meal-pick";
import { activeMealSizesUsing, createPortionSizeService } from "../portion-sizes/service";
import { mondayOf, startWindow, toIso } from "../plan-builder";
import { createSettingsService } from "../settings/service";
import { KEPT_MS } from "../unfinished/service";
import type {
  CreateDishInput,
  CreateMealSizeInput,
  DishPlansInput,
  RecipeInput,
  RecipeSourceInput,
  SetActiveInput,
  CreateCategoryInput, UpdateCategoryInput,
  UpdateDishInput,
  UpdateMealSizeInput,
  UpdatePlanInput,
  CreatePlanInput,
} from "./schemas";
import { vegCheck, type VegReason } from "./veg";

export type MealSizeRow = {
  id: string;
  key: string;
  description: string | null;
  planId: string;
  planKey: string;
  planName: string;
  /** The portion size key, and its current name ("" when the size is gone). */
  tier: string;
  sizeName: string;
  meals: string;
  name: string;
  priceAed: number;
  /** What a day with every active meal time costs. */
  fullDayAed: number;
  active: boolean;
  kcalMin: number;
  kcalMax: number;
  /** Servings in one day: every item's GU times its category's servings per GU. */
  servings: number;
  /** `time` is the key of the meal time its category is delivered at ("" when none fits); `kcal` is this item's [min, max] and `servings` what it serves. */
  items: { id: string; category: string; label: string; gu: number; servings: number; times: string[]; kcal: [number, number] }[];
};
export type MealSizeOptions = {
  /** `kcal` is the [lightest, heaviest] dish for one serving, by plan key; a plan with no dish that has a recipe is left out. */
  categories: { key: string; label: string; servingsPerGu: number; planKeys: string[]; kcal: Record<string, [number, number]> }[];
  mealTimes: { id: string; key: string; label: string }[];
  /** `sizes` are the ones the plan ticks that are switched on. */
  plans: { id: string; key: string; name: string; active: boolean; sizes: { key: string; name: string; scale: number }[] }[];
};
export type CatalogDishRow = {
  id: string;
  code: string;
  name: string;
  category: string | null;
  slot: string;
  veg: boolean;
  region: string | null;
  description: string | null;
  image: string | null;
  cycleDay: number;
  active: boolean;
  planKeys: string[];
  /** Per plan key, one Medium serving: calories (as the public menu counts them) and the lines that make them. A plan with no lines is absent. No grams or costs. */
  recipes: DishRecipes;
  /** Across the plans the dish is offered to that have a recipe; null when none has. */
  kcalRange: [number, number] | null;
  /** Offered plan keys with no recipe, and with fewer lines than a recipe needs. */
  missing: string[];
  short: string[];
};
export type StaffPlanRow = {
  categories: string[];
  id: string;
  key: string;
  name: string;
  description: string | null;
  image: string | null;
  tagLabel: string | null;
  tagColor: string | null;
  /** The sizes the plan ticks, in list order. A switched-off one stays here so staff can untick it. */
  sizes: { key: string; name: string; active: boolean }[];
  /** Ids of the meal times the plan allows, retired ones too. */
  /** Active dishes in an enabled category offered to the plan, the ones the website shows. */
  dishes: number;
  active: boolean;
};
export type RecipeSourceLine = { ingredientId: string; name: string; role: string; gramsM: number; retired: boolean };
export type RecipeDish = { id: string; code: string; name: string; planKeys: string[] };
/** `mealTimeIds` is when its food is delivered, once each; empty when no meal time fits. */
export type CategoryRow = { id: string; key: string; label: string; sortOrder: number; servingsPerGu: number; active: boolean; dishes: number; plans: string[]; planIds: string[]; mealTimeIds: string[] };
type Refusal = { ok: false; code: "invalid" | "not_found" | "no_recipe" | "no_pick" | "slot_taken" | "has_orders" | "name_taken" | "photo_required" | "size_in_use" | "size_not_offered" | "category_in_use" | "plan_in_use" | "meal_time_in_use" | "meal_time_not_offered" | VegReason; message?: string };
export type CatalogResult = { ok: true } | Refusal;

const invalid = { ok: false, code: "invalid" } as const;
const notFound = { ok: false, code: "not_found" } as const;
/** The four written plans have a plate of their own; any other plan needs a photo. */
const hasOwnPlate = (planKey: string | undefined) => BUILT_IN_PLANS.some((b) => b.id === planKey);
const photoRequired = { ok: false, code: "photo_required" } as const;
const suffix = customAlphabet("ABCDEFGHJKLMNPQRSTUVWXYZ23456789", 6);
const appCode = () => `APP-${suffix()}`;
// The flag each kind retires by: fixed names, never from input.
const FLAGS = {
  plan: { table: "plans", column: "active" },
  meal_size: { table: "meal_sizes", column: "active" },
  dish: { table: "dishes", column: "active" },
  category: { table: "dish_categories", column: "enabled" },
  ingredient: { table: "ingredients", column: "active" },
} as const;
const changed = (r: unknown) => (r as { meta?: { changes?: number } })?.meta?.changes === 1;

// Dishes, recipes and meal sizes, bound to one organisation. Every write is audited in its own batch.
export function createCatalogService(db: CrmDb, org: string, newCode: () => string = appCode, now: () => number = Date.now) {
  const mealTimes = createMealTimeService(db, org);
  const audit = (actor: Actor, action: string, target: string, data: object) => {
    const at = Date.now();
    return sql`INSERT INTO audit_log (id, created_at, created_by, organization_id, action, actor_id, target, data)
      SELECT ${newId("aud")}, ${at}, ${actor.userId}, ${org}, ${action}, ${actor.userId}, ${target}, ${JSON.stringify(data)}`;
  };
  const dishOf = async (id: string) =>
    (await db.all<{ veg: number; category: string | null }>(sql`SELECT veg, category FROM dishes WHERE id = ${id} AND organization_id = ${org}`))[0];
  // 0 means no cycle day; any other day must fall inside the cycle, or it never comes up.
  const cycleDayFits = async (day = 0) => day === 0 || day <= (await menuCycle(db, org)).menuCycleDays;
  const retiredCategory = async (key: string) => (await categoryOptions(db, org)).some((c) => c.key === key && !c.active);
  const plans = () => db.all<{ id: string; key: string; veg_only: number }>(sql`SELECT id, key, veg_only FROM plans WHERE organization_id = ${org}`);
  const list = (values: string[]) => sql`(${sql.join(values.map((v) => sql`${v}`), sql`, `)})`;
  const categoryKeys = async () =>
    new Set((await db.all<{ key: string }>(sql`SELECT key FROM dish_categories WHERE organization_id = ${org}`)).map((c) => c.key));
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
    // A dish with no recipe has no calories to speak of: it would pull the lightest down to 0.
    for (const d of dishes.values()) if (d.lines.length) out.set(d.slot, [...(out.get(d.slot) ?? []), totals(d.lines).kcal]);
    return out;
  };

  /** The public page shows one size for a plan and portion, so only one may be on sale. */
  const slotTaken = async (planId: string, tier: string, except = "") =>
    (await db.all(sql`SELECT 1 AS x FROM meal_sizes WHERE organization_id = ${org} AND plan_id = ${planId} AND tier = ${tier} AND active = 1 AND custom = 0 AND id <> ${except}`)).length > 0;

  /** The plan ticks the size; a meal size on sale also needs it switched on. */
  const sizeOffered = async (planId: string, key: string, active: boolean) => {
    const [size] = await db.all<{ active: number | null }>(
      sql`SELECT z.active FROM plan_sizes s LEFT JOIN portion_sizes z ON z.organization_id = s.organization_id AND z.key = s.size_key
        WHERE s.organization_id = ${org} AND s.plan_id = ${planId} AND s.size_key = ${key}`,
    );
    return Boolean(size && (!active || size.active));
  };
  const notOffered = { ok: false, code: "size_not_offered" } as const;

  // Category key to the ids of the meal times it is delivered at. A category no meal time fits is not in the map.
  const categoryTimes = async () => {
    const rows = await db.all<{ key: string; id: string }>(sql`SELECT i.category AS key, t.id
      FROM (SELECT organization_id, key AS category FROM dish_categories WHERE organization_id = ${org}) i
      JOIN meal_times t ON t.organization_id = i.organization_id AND t.id IN ${itemTimeIds} ORDER BY t.sort_order, t.rowid`);
    const out = new Map<string, string[]>();
    for (const r of rows) out.set(r.key, [...(out.get(r.key) ?? []), r.id]);
    return out;
  };

  /**
   * Menu rows and customer choices carry '' under a category with one meal time and the time's id under one with several,
   * so they move with the category's times, from this week on: past weeks stay as they were cooked.
   * A new time starts with the dishes of the time it replaces, or of one the category keeps.
   */
  const moveMenuToTimes = async (categoryId: string, next: string[], actor: Actor, at: number): Promise<SQL[]> => {
    const linked = await db.all<{ id: string }>(sql`SELECT l.meal_time_id AS id FROM category_meal_times l JOIN meal_times t ON t.id = l.meal_time_id
      WHERE l.category_id = ${categoryId} AND l.organization_id = ${org} ORDER BY t.sort_order, t.rowid`);
    const had = linked.length > 1 ? linked.map((l) => l.id) : [""];
    const want = next.length > 1 ? next : [""];
    if (had.length === want.length && had.every((t) => want.includes(t))) return [];
    const monday = mondayOf(toIso(startWindow(new Date(now()), await createSettingsService(db, org, now).rules()).today));
    const mine = sql`category_id = ${categoryId} AND organization_id = ${org}
      AND menu_week_id IN (SELECT id FROM menu_weeks WHERE organization_id = ${org} AND week_start >= ${monday})`;
    // Fails the whole batch if someone else changed the times since they were read above: the moves below would delete the wrong rows.
    const unchanged = sql`INSERT INTO dish_categories (id) SELECT NULL
      WHERE (SELECT coalesce(group_concat(id), '') FROM (SELECT meal_time_id AS id FROM category_meal_times WHERE category_id = ${categoryId} AND organization_id = ${org} ORDER BY meal_time_id)) <> ${linked.map((l) => l.id).sort().join(",")}`;
    if (next.length === 1) {
      const keep = had.includes(next[0]) ? next[0] : had[0];
      return [unchanged, ...["menu_items", "meal_selections"].flatMap((name) => [
        // '' rows stay: a category linked to several times before times had their own dishes still has them.
        sql`DELETE FROM ${sql.identifier(name)} WHERE ${mine} AND meal_time_id NOT IN ${list([keep, ""])}`,
        sql`UPDATE OR REPLACE ${sql.identifier(name)} SET meal_time_id = '' WHERE ${mine}`,
      ])];
    }
    const source = had.find((t) => want.includes(t)) ?? had[0];
    const dropped = had.filter((t) => !want.includes(t));
    const added = want.filter((t) => !had.includes(t)).map((t, n) => ({ t, from: dropped[n] ?? source }));
    return [
      unchanged,
      ...added.map(({ t, from }) => sql`INSERT INTO menu_items (id, created_at, created_by, updated_at, updated_by, organization_id, menu_week_id, day_of_week, category_id, meal_time_id, dish_id, is_default, position)
        SELECT 'mni_' || lower(hex(randomblob(6))), ${at}, ${actor.userId}, ${at}, ${actor.userId}, organization_id, menu_week_id, day_of_week, category_id, ${t}, dish_id, is_default, position
        FROM menu_items WHERE ${mine} AND meal_time_id = ${from}`),
      // A choice made at a time that goes away, including the single time before a split, holds at the time replacing it.
      ...added.filter(({ from }) => dropped.includes(from) || had[0] === "").map(({ t, from }) => sql`INSERT INTO meal_selections (id, created_at, created_by, updated_at, updated_by, organization_id, order_id, menu_week_id, day_of_week, category_id, meal_time_id, person_index, pick_index, dish_id)
          SELECT 'msl_' || lower(hex(randomblob(6))), created_at, created_by, ${at}, ${actor.userId}, organization_id, order_id, menu_week_id, day_of_week, category_id, ${t}, person_index, pick_index, dish_id
          FROM meal_selections WHERE ${mine} AND meal_time_id = ${from}`),
      sql`DELETE FROM menu_items WHERE ${mine} AND meal_time_id NOT IN ${list(want)}`,
      sql`DELETE FROM meal_selections WHERE ${mine} AND meal_time_id NOT IN ${list(want)}`,
    ];
  };

  const noTime = (label: string) => ({ ok: false, code: "meal_time_not_offered", message: `Choose when ${label} is delivered first, on the category.` }) as const;

  /** What a save and a new size share: the plan's own categories, a delivery time for each category and a pick to be sold by. */
  const checkItems = async (planId: string, items: CreateMealSizeInput["items"], active: boolean): Promise<Refusal | { ok: true; labels: Map<string, string> }> => {
    const [linked, times, rule, ofCategory] = await Promise.all([
      db.all<{ key: string; label: string }>(
        sql`SELECT c.key, c.label FROM category_plans l JOIN dish_categories c ON c.id = l.category_id AND c.organization_id = l.organization_id
          WHERE l.organization_id = ${org} AND l.plan_id = ${planId}`,
      ),
      mealTimes.list(),
      mealTimes.pickRule(),
      categoryTimes(),
    ]);
    const labels = new Map(linked.map((c) => [c.key, c.label]));
    const categories = items.map((i) => i.category);
    if (!categories.length || new Set(categories).size !== categories.length) return invalid;
    if (categories.some((c) => !labels.has(c))) return invalid;
    const untimed = categories.find((c) => !ofCategory.has(c));
    if (untimed) return noTime(labels.get(untimed)!);
    // The same rule New order and the public page sell by: a size with no valid pick is not shown at all.
    const onSale = times.filter((t) => t.active);
    const offered = onSale.filter((t) => categories.some((c) => ofCategory.get(c)?.includes(t.id)));
    if (active && !validPicks(offered, rule).length) return { ok: false, code: "no_pick", message: saleHint(rule) };
    return { ok: true, labels };
  };

  const itemRows = (sizeId: string, planId: string, items: CreateMealSizeInput["items"], labels: Map<string, string>, actor: Actor, at: number) =>
    items.map(
      (i, n) => sql`INSERT INTO meal_size_items (id, created_at, created_by, updated_at, updated_by, organization_id, meal_size_id, name, label, category, plan_id, tu_amount, sort_order)
        VALUES (${newId("msi")}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${sizeId}, ${labels.get(i.category)}, ${labels.get(i.category)}, ${i.category}, ${planId}, ${Math.round(i.gu * 100)}, ${n})`,
    );

  /** Whether every key is a size of this kitchen that is switched on. */
  const onOffer = async (keys: string[]) => {
    const on = new Set((await createPortionSizeService(db, org).list()).filter((s) => s.active).map((s) => s.key));
    return keys.every((k) => on.has(k));
  };

  const planSizeRows = (planId: string, sizes: UpdatePlanInput["sizes"], actor: Actor, at: number, guard = sql`1`) =>
    sizes.map(
      (s) => sql`INSERT INTO plan_sizes (id, created_at, created_by, updated_at, updated_by, organization_id, plan_id, size_key)
        SELECT ${newId("pls")}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${planId}, ${s} WHERE ${guard}`,
    );

  return {
    /** Every plan, retired ones too, for staff. Customers see createKitchenService().plans(). */
    async staffPlans(): Promise<StaffPlanRow[]> {
      const [rows, sizes, cats, dishCounts] = await Promise.all([
        db.all<{ id: string; key: string; name: string; description: string | null; image: string | null; tagLabel: string | null; tagColor: string | null; active: number }>(
          sql`SELECT id, key, name, description, image, tag_label AS tagLabel, tag_color AS tagColor, active FROM plans WHERE organization_id = ${org} ORDER BY sort_order`,
        ),
        db.all<{ plan_id: string; key: string; name: string; active: number }>(
          sql`SELECT s.plan_id, s.size_key AS key, z.name, z.active FROM plan_sizes s
            JOIN portion_sizes z ON z.organization_id = s.organization_id AND z.key = s.size_key
            WHERE s.organization_id = ${org} ORDER BY z.sort_order, z.rowid`,
        ),
        db.all<{ plan_id: string; key: string }>(
          sql`SELECT l.plan_id, c.key FROM category_plans l JOIN dish_categories c ON c.id = l.category_id AND c.organization_id = l.organization_id
            WHERE l.organization_id = ${org} ORDER BY c.sort_order, c.rowid`,
        ),
        db.all<{ plan_id: string; n: number }>(
          sql`SELECT l.plan_id, count(*) AS n FROM dish_plans l JOIN dishes d ON d.id = l.dish_id AND d.active = 1
            JOIN dish_categories c ON c.organization_id = d.organization_id AND c.key = d.category AND c.enabled = 1
            WHERE l.organization_id = ${org} GROUP BY l.plan_id`,
        ),
      ]);
      return rows.map((r) => ({
        ...r,
        dishes: dishCounts.find((d) => d.plan_id === r.id)?.n ?? 0,
        active: Boolean(r.active),
        sizes: sizes.filter((s) => s.plan_id === r.id).map(({ plan_id, active, ...s }) => ({ ...s, active: Boolean(active) })),
        categories: cats.filter((c) => c.plan_id === r.id).map((c) => c.key),
      }));
    },

    /** By plan id: the categories its meal sizes on sale use and it has no dish for, by the rule the order service sells by. */
    async dishless(): Promise<Map<string, Dishless[]>> {
      const rows = await db.all<{ plan_id: string; category: string; size: string; veg_only: number }>(
        sql`SELECT DISTINCT m.plan_id, coalesce(c.label, i.category) AS category, z.name AS size, p.veg_only FROM meal_size_items i
          JOIN meal_sizes m ON m.id = i.meal_size_id AND m.organization_id = i.organization_id AND m.active = 1
          JOIN plans p ON p.id = m.plan_id
          JOIN plan_sizes s ON s.plan_id = m.plan_id AND s.size_key = m.tier
          JOIN portion_sizes z ON z.organization_id = m.organization_id AND z.key = m.tier AND z.active = 1
          LEFT JOIN dish_categories c ON c.organization_id = i.organization_id AND c.key = i.category
          WHERE i.organization_id = ${org} AND NOT EXISTS (SELECT 1 FROM dish_plans l JOIN dishes d ON d.id = l.dish_id AND d.organization_id = l.organization_id
            WHERE l.organization_id = i.organization_id AND l.plan_id = m.plan_id AND d.active = 1 AND d.category = i.category AND (p.veg_only = 0 OR d.veg = 1))
          ORDER BY c.sort_order, z.sort_order`,
      );
      const out = new Map<string, Dishless[]>();
      for (const r of rows) {
        const list = out.get(r.plan_id) ?? [];
        const known = list.find((d) => d.category === r.category);
        if (known) known.sizes.push(r.size);
        else list.push({ category: r.category, sizes: [r.size], vegOnly: Boolean(r.veg_only) });
        out.set(r.plan_id, list);
      }
      return out;
    },

    /** By plan id: what saves without an error here and then goes wrong for a customer. `sellable` is the meal sizes that can be ordered. */
    async saleWarnings(sellable: ReadonlySet<string>): Promise<Map<string, SaleNeed[]>> {
      const [rule, empty, sizes, untimed, uncooked, plans] = await Promise.all([
        pickRule(db, org),
        db.all<{ plan_id: string; size: string }>(
          sql`SELECT s.plan_id, z.name AS size FROM plan_sizes s
            JOIN portion_sizes z ON z.organization_id = s.organization_id AND z.key = s.size_key AND z.active = 1
            WHERE s.organization_id = ${org} AND NOT EXISTS (SELECT 1 FROM meal_sizes m WHERE m.organization_id = s.organization_id AND m.plan_id = s.plan_id AND m.tier = s.size_key AND m.active = 1)
            ORDER BY z.sort_order`,
        ),
        db.all<{ id: string; plan_id: string; size: string; meals: string }>(
          sql`SELECT m.id, m.plan_id, z.name AS size, (SELECT json_group_array(json_object(
              'name', coalesce(c.label, i.category),
              'dish', EXISTS (SELECT 1 FROM dish_plans l JOIN dishes d ON d.id = l.dish_id AND d.organization_id = l.organization_id JOIN plans p ON p.id = l.plan_id
                WHERE l.organization_id = i.organization_id AND l.plan_id = m.plan_id AND d.active = 1 AND d.category = i.category AND (p.veg_only = 0 OR d.veg = 1)),
              'time', EXISTS (SELECT 1 FROM meal_times t WHERE t.organization_id = i.organization_id AND t.id IN ${itemTimeIds} AND t.active = 1)))
              FROM meal_size_items i LEFT JOIN dish_categories c ON c.organization_id = i.organization_id AND c.key = i.category
              WHERE i.organization_id = m.organization_id AND i.meal_size_id = m.id) AS meals
            FROM meal_sizes m
            JOIN plan_sizes s ON s.plan_id = m.plan_id AND s.size_key = m.tier
            JOIN portion_sizes z ON z.organization_id = m.organization_id AND z.key = m.tier AND z.active = 1
            WHERE m.organization_id = ${org} AND m.active = 1 ORDER BY z.sort_order`,
        ),
        db.all<{ plan_id: string; size: string; category: string }>(
          sql`SELECT DISTINCT m.plan_id, z.name AS size, coalesce(c.label, i.category) AS category FROM meal_size_items i
            JOIN meal_sizes m ON m.id = i.meal_size_id AND m.organization_id = i.organization_id AND m.active = 1
            JOIN plan_sizes s ON s.plan_id = m.plan_id AND s.size_key = m.tier
            JOIN portion_sizes z ON z.organization_id = m.organization_id AND z.key = m.tier AND z.active = 1
            LEFT JOIN dish_categories c ON c.organization_id = i.organization_id AND c.key = i.category
            LEFT JOIN meal_times t ON t.organization_id = i.organization_id AND t.id IN ${itemTimeIds} AND t.active = 1
            WHERE i.organization_id = ${org} AND t.id IS NULL ORDER BY z.sort_order`,
        ),
        db.all<{ plan_id: string; n: number }>(
          sql`SELECT l.plan_id, count(*) AS n FROM dish_plans l JOIN dishes d ON d.id = l.dish_id AND d.active = 1
            JOIN plans p ON p.id = l.plan_id
            WHERE l.organization_id = ${org} AND NOT EXISTS (SELECT 1 FROM recipe_lines r WHERE r.dish_id = d.id AND r.plan_key = p.key) GROUP BY l.plan_id`,
        ),
        db.all<{ id: string; key: string; image: string | null }>(sql`SELECT id, key, image FROM plans WHERE organization_id = ${org}`),
      ]);
      const out = new Map<string, SaleNeed[]>();
      const add = (plan: string, text: string, how: string, to: SaleNeed["to"]) => out.set(plan, [...(out.get(plan) ?? []), { text, how, to }]);
      for (const r of empty) add(r.plan_id, `Add a meal size for ${r.size}. It is ticked on this plan and has none, so customers do not see it`, `Open Meal sizes and press New meal size. Pick this plan and ${r.size}, tick its meals, set the price and save. If you do not sell ${r.size}, press the pencil on this plan and untick it.`, "meal-sizes");
      for (const r of sizes) {
        if (sellable.has(r.id)) continue;
        const meals = JSON.parse(r.meals) as { name: string; dish: number; time: number }[];
        const ready = [...new Set(meals.filter((m) => m.dish && m.time).map((m) => m.name))];
        const steps = [...new Set(meals.flatMap((m) => [
          ...(m.dish ? [] : [`${m.name} has no dish on this plan: open Dishes, open a ${m.name} dish and press Add recipe for this plan.`]),
          ...(m.time ? [] : [`${m.name} has no delivery time: open Dishes, then Categories, press the pencil on ${m.name} and tick a time under Delivered at.`]),
        ]))];
        if (!steps.length) steps.push(`Open Meal sizes, edit ${r.size} and tick more meals, or lower Fewest meals to pick in Settings > Kitchen.`);
        add(r.plan_id, `${r.size} cannot be ordered. Customers pick at least ${rule.minMeals} ${rule.minMeals === 1 ? "meal" : "meals"}, and ${ready.length ? `only ${ready.join(", ")} can be delivered` : "none of its meals can be delivered"}`, `${steps.join(" ")} If you do not sell ${r.size}, press the pencil on this plan and untick it.`, "meal-sizes");
      }
      for (const r of untimed) add(r.plan_id, `Choose when ${r.category} is delivered on ${r.size}. Its category has no delivery time, or that time is switched off`, `Open Dishes, then Categories. Press the pencil on ${r.category}, tick a time under Delivered at, then Save. If the time is switched off, switch it on in Meal times.`, "dishes");
      for (const r of uncooked) add(r.plan_id, r.n === 1 ? "Add the recipe for 1 dish on this plan. Its calories are missing on the website" : `Add the recipes for ${r.n} dishes on this plan. Their calories are missing on the website`, "Open Dishes, press Filter and pick Recipes: Needs attention. Open each dish and press Add recipe for this plan.", "dishes");
      for (const p of plans) if (!p.image && !hasOwnPlate(p.key)) add(p.id, "Add a picture. Customers see an empty plate for this plan", "Press the pencil on this plan, choose a file under Picture, then Save.", "plans");
      return out;
    },

    async updatePlan(input: UpdatePlanInput, actor: Actor): Promise<CatalogResult> {
      const [[plan], ticked, linked, known] = await Promise.all([
        db.all<{ key: string }>(sql`SELECT key FROM plans WHERE id = ${input.id} AND organization_id = ${org}`),
        db.all<{ key: string }>(sql`SELECT size_key AS key FROM plan_sizes WHERE plan_id = ${input.id} AND organization_id = ${org}`),
        db.all<{ key: string }>(sql`SELECT c.key FROM category_plans l JOIN dish_categories c ON c.id = l.category_id AND c.organization_id = l.organization_id
          WHERE l.plan_id = ${input.id} AND l.organization_id = ${org}`),
        categoryKeys(),
      ]);
      if (!plan) return notFound;
      if (!input.image && !hasOwnPlate(plan.key)) return photoRequired;
      const before = new Set(ticked.map((s) => s.key));
      const after = new Set(input.sizes);
      if (!(await onOffer([...after].filter((k) => !before.has(k))))) return invalid;
      const removed = [...before].filter((k) => !after.has(k));
      const had = new Set(linked.map((c) => c.key));
      const want = input.categoryKeys ? new Set(input.categoryKeys) : had;
      const added = [...want].filter((k) => !had.has(k));
      if (added.some((k) => !known.has(k))) return invalid;
      const dropped = [...had].filter((k) => !want.has(k));
      const usesDropped = sql`FROM meal_size_items i JOIN meal_sizes m ON m.id = i.meal_size_id AND m.organization_id = i.organization_id
        WHERE m.organization_id = ${org} AND m.plan_id = ${input.id} AND m.active = 1 AND m.custom = 0 AND i.category IN ${list(dropped)}`;
      // The guards are in every write, so a meal size switched on since the page loaded still blocks the untick.
      const free = sql.join(
        [
          removed.length
            ? sql`NOT EXISTS (SELECT 1 FROM meal_sizes m WHERE m.organization_id = ${org} AND m.plan_id = ${input.id} AND m.active = 1 AND m.custom = 0 AND m.tier IN ${list(removed)})`
            : sql`1`,
          dropped.length ? sql`NOT EXISTS (SELECT 1 ${usesDropped})` : sql`1`,
        ],
        sql` AND `,
      );
      const at = Date.now();
      const [upd] = await atomic(db, () => [
        sql`UPDATE plans SET name = ${input.name}, description = ${input.description || null}, image = ${input.image || null},
          tag_label = ${input.tagLabel || null}, tag_color = ${input.tagLabel ? (input.tagColor ?? "green") : null}, updated_at = ${at}, updated_by = ${actor.userId}
          WHERE id = ${input.id} AND organization_id = ${org} AND ${free}`,
        { onlyIfPreviousChanged: 1 as const, query: audit(actor, "plan.update", input.id, input) },
        sql`DELETE FROM plan_sizes WHERE plan_id = ${input.id} AND organization_id = ${org} AND ${free}`,
        ...planSizeRows(input.id, input.sizes, actor, at, free),
        ...(dropped.length
          ? [sql`DELETE FROM category_plans WHERE plan_id = ${input.id} AND organization_id = ${org} AND ${free}
              AND category_id IN (SELECT id FROM dish_categories WHERE organization_id = ${org} AND key IN ${list(dropped)})`]
          : []),
        ...(added.length
          ? [sql`INSERT INTO category_plans (id, created_at, created_by, updated_at, updated_by, organization_id, category_id, plan_id)
              SELECT 'cpl_' || lower(hex(randomblob(10))), ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, id, ${input.id} FROM dish_categories
              WHERE organization_id = ${org} AND key IN ${list(added)} AND ${free}`]
          : []),
      ]);
      if (changed(upd)) return { ok: true };
      for (const key of removed) {
        const names = await activeMealSizesUsing(db, org, key, input.id);
        if (names.length) return { ok: false, code: "size_in_use", message: `Used by ${names.join(", ")}. Switch those meal sizes off first.` };
      }
      if (dropped.length) {
        const names = (await db.all<{ name: string }>(sql`SELECT DISTINCT m.name ${usesDropped}`)).map((m) => m.name);
        if (names.length) return { ok: false, code: "category_in_use", message: `Used by ${names.join(", ")}. Switch those meal sizes off first.` };
      }
      return notFound;
    },

    /** A plan made in the app. It takes another plan's dishes and recipes, so the kitchen has something to cook for it. */
    async createPlan(input: CreatePlanInput, actor: Actor): Promise<CatalogResult> {
      const rows = await db.all<{ id: string; key: string; name: string; sort_order: number }>(sql`SELECT id, key, name, sort_order FROM plans WHERE organization_id = ${org}`);
      if (rows.some((p) => p.name.toLowerCase() === input.name.toLowerCase())) return { ok: false, code: "name_taken" };
      if (!input.image) return photoRequired;
      const source = input.copyFromPlanId ? rows.find((p) => p.id === input.copyFromPlanId) : null;
      if (source === undefined || !(await onOffer(input.sizes))) return invalid;
      if (input.categoryKeys) {
        const known = await categoryKeys();
        if (input.categoryKeys.some((k) => !known.has(k))) return invalid;
      }
      const picked = input.categoryKeys && list(input.categoryKeys);
      // Recipes point at a plan by this key, so it is letters, digits and underscores, and fixed from here on.
      const base = input.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 28) || "plan";
      let key = base;
      for (let n = 2; rows.some((p) => p.key === key); n++) key = `${base}_${n}`;
      const planId = newId("pln");
      const at = Date.now();
      const stamp = sql`${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}`;
      const rowId = (prefix: string) => sql`${prefix} || lower(hex(randomblob(10)))`;
      // A vegetarian plan takes only what has nothing but vegetarian ingredients.
      const vegLinks = sql`AND EXISTS (SELECT 1 FROM dishes d WHERE d.id = l.dish_id AND d.veg = 1)
        AND NOT EXISTS (SELECT 1 FROM recipe_lines r JOIN ingredients i ON i.id = r.ingredient_id WHERE r.dish_id = l.dish_id AND r.plan_key = ${source?.key ?? ""} AND i.veg = 0)`;
      await atomic(db, () => [
        // Prices are set on Meal sizes; nothing sells the plan before that.
        sql`INSERT INTO plans (id, created_at, created_by, updated_at, updated_by, organization_id, key, name, description, image, tag_label, tag_color, veg_only, sort_order)
          VALUES (${planId}, ${stamp}, ${key}, ${input.name}, ${input.description || null}, ${input.image || null},
            ${input.tagLabel || null}, ${input.tagLabel ? (input.tagColor ?? "green") : null}, ${input.vegOnly ? 1 : 0}, ${Math.max(0, ...rows.map((p) => p.sort_order)) + 1})`,
        ...planSizeRows(planId, input.sizes, actor, at),
        source && !picked
          ? sql`INSERT INTO category_plans (id, created_at, created_by, updated_at, updated_by, organization_id, category_id, plan_id)
              SELECT ${rowId("cpl_")}, ${stamp}, category_id, ${planId} FROM category_plans WHERE organization_id = ${org} AND plan_id = ${source.id}`
          : sql`INSERT INTO category_plans (id, created_at, created_by, updated_at, updated_by, organization_id, category_id, plan_id)
              SELECT ${rowId("cpl_")}, ${stamp}, id, ${planId} FROM dish_categories WHERE organization_id = ${org} ${picked ? sql`AND key IN ${picked}` : sql``}`,
        ...(source
          ? [
              sql`INSERT INTO dish_plans (id, created_at, created_by, updated_at, updated_by, organization_id, dish_id, plan_id)
                SELECT ${rowId("dpl_")}, ${stamp}, l.dish_id, ${planId} FROM dish_plans l WHERE l.organization_id = ${org} AND l.plan_id = ${source.id} ${input.vegOnly ? vegLinks : sql``}
                ${picked ? sql`AND EXISTS (SELECT 1 FROM dishes d WHERE d.id = l.dish_id AND d.category IN ${picked})` : sql``}`,
              sql`INSERT INTO recipe_lines (id, created_at, created_by, updated_at, updated_by, organization_id, dish_id, plan_key, role, ingredient_id, grams_s, grams_m, grams_l, sort_order)
                SELECT ${rowId("rcl_")}, ${stamp}, dish_id, ${key}, role, ingredient_id, grams_s, grams_m, grams_l, sort_order FROM recipe_lines
                WHERE organization_id = ${org} AND plan_key = ${source.key} AND dish_id IN (SELECT dish_id FROM dish_plans WHERE plan_id = ${planId})`,
              sql`UPDATE dishes SET offered_to = (SELECT json_group_array(p.key) FROM dish_plans l JOIN plans p ON p.id = l.plan_id WHERE l.dish_id = dishes.id)
                WHERE organization_id = ${org} AND id IN (SELECT dish_id FROM dish_plans WHERE plan_id = ${planId})`,
            ]
          : []),
        audit(actor, "plan.create", planId, { key, ...input }),
      ]);
      return { ok: true };
    },

    /** Only a plan that nothing uses. Its dish links, categories, sizes and recipes go with it. */
    async deletePlan(id: string, actor: Actor): Promise<CatalogResult> {
      const [plan] = await db.all<{ key: string; name: string }>(sql`SELECT key, name FROM plans WHERE id = ${id} AND organization_id = ${org}`);
      if (!plan) return notFound;
      // Orders, inquiries, checkouts and recipe lines name a plan by its key, so no foreign key guards those.
      // A checkout counts while staff can still see and dismiss it under Unfinished checkouts.
      const unused = sql`NOT EXISTS (SELECT 1 FROM orders WHERE organization_id = ${org} AND plan_key = ${plan.key})
        AND NOT EXISTS (SELECT 1 FROM inquiries WHERE organization_id = ${org} AND plan_interest = ${plan.key})
        AND NOT EXISTS (SELECT 1 FROM checkout_drafts WHERE organization_id = ${org} AND plan = ${plan.key} AND dismissed_at IS NULL AND updated_at > ${Date.now() - KEPT_MS})
        AND NOT EXISTS (SELECT 1 FROM meal_sizes WHERE organization_id = ${org} AND plan_id = ${id})
        AND NOT EXISTS (SELECT 1 FROM meal_size_items WHERE organization_id = ${org} AND plan_id = ${id})
        AND NOT EXISTS (SELECT 1 FROM dishes WHERE organization_id = ${org} AND plan_id = ${id})`;
      const [, , gone] = await atomic(db, () => [
        sql`UPDATE dishes SET offered_to = (SELECT json_group_array(p.key) FROM dish_plans l JOIN plans p ON p.id = l.plan_id WHERE l.dish_id = dishes.id AND l.plan_id != ${id}),
            updated_at = ${Date.now()}, updated_by = ${actor.userId}
          WHERE organization_id = ${org} AND id IN (SELECT dish_id FROM dish_plans WHERE plan_id = ${id}) AND ${unused}`,
        sql`DELETE FROM recipe_lines WHERE organization_id = ${org} AND plan_key = ${plan.key} AND ${unused}`,
        sql`DELETE FROM plans WHERE id = ${id} AND organization_id = ${org} AND ${unused}`,
        { onlyIfPreviousChanged: 1 as const, query: audit(actor, "plan.delete", id, plan) },
      ]);
      // Cascaded rows may be counted too, so any change means the plan went.
      return (gone as { meta?: { changes?: number } }).meta?.changes ? { ok: true } : { ok: false, code: "plan_in_use" };
    },

    async categories(): Promise<CategoryRow[]> {
      const [rows, links, times] = await Promise.all([
        db.all<{ id: string; key: string; label: string; enabled: number; sort_order: number; tu_unit_size: number; dishes: number }>(
          sql`SELECT c.id, c.key, c.label, c.enabled, c.sort_order, c.tu_unit_size,
              (SELECT count(*) FROM dishes d WHERE d.organization_id = c.organization_id AND d.category = c.key) AS dishes
            FROM dish_categories c WHERE c.organization_id = ${org} ORDER BY c.sort_order, c.rowid`,
        ),
        db.all<{ category_id: string; id: string; name: string }>(
          sql`SELECT l.category_id, p.id, p.name FROM category_plans l JOIN plans p ON p.id = l.plan_id WHERE l.organization_id = ${org} ORDER BY p.sort_order`,
        ),
        categoryTimes(),
      ]);
      return rows.map((r) => ({
        id: r.id,
        key: r.key,
        label: r.label,
        sortOrder: r.sort_order,
        servingsPerGu: r.tu_unit_size / 100,
        active: Boolean(r.enabled),
        dishes: r.dishes,
        plans: links.filter((l) => l.category_id === r.id).map((l) => l.name),
        planIds: links.filter((l) => l.category_id === r.id).map((l) => l.id),
        mealTimeIds: times.get(r.key) ?? [],
      }));
    },

    async createCategory(input: CreateCategoryInput, actor: Actor): Promise<CatalogResult> {
      const [taken, times, known] = await Promise.all([categoryKeys(), mealTimes.list(), plans()]);
      const timeIds = [...new Set(input.mealTimeIds)];
      if (timeIds.some((id) => !times.some((t) => t.id === id)) || input.planIds.some((p) => !known.some((x) => x.id === p))) return invalid;
      // The key is fixed from here on: dishes and meal size items point at it.
      const key = input.label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 32);
      if (!key) return invalid;
      if (taken.has(key)) return { ok: false, code: "name_taken" };
      const id = newId("slt");
      const at = Date.now();
      await atomic(db, () => [
        sql`INSERT INTO dish_categories (id, created_at, created_by, updated_at, updated_by, organization_id, key, label, enabled, sort_order, tu_unit_size)
          SELECT ${id}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${key}, ${input.label}, 1, coalesce(max(sort_order) + 1, 0), ${Math.round(input.servingsPerGu * 100)}
          FROM dish_categories WHERE organization_id = ${org}`,
        audit(actor, "category.create", id, { key, ...input }),
        ...timeIds.map((t) => sql`INSERT INTO category_meal_times (id, created_at, created_by, updated_at, updated_by, organization_id, category_id, meal_time_id)
          VALUES (${newId("cmt")}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${id}, ${t})`),
        ...[...new Set(input.planIds)].map((p) => sql`INSERT INTO category_plans (id, created_at, created_by, updated_at, updated_by, organization_id, category_id, plan_id)
          VALUES (${newId("cpl")}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${id}, ${p})`),
      ]);
      return { ok: true };
    },

    async updateCategory(input: UpdateCategoryInput, actor: Actor): Promise<CatalogResult> {
      const unit = input.servingsPerGu === undefined ? null : Math.round(input.servingsPerGu * 100);
      const timeIds = input.mealTimeIds && [...new Set(input.mealTimeIds)];
      if (timeIds) {
        const known = await mealTimes.list();
        if (timeIds.some((id) => !known.some((t) => t.id === id))) return invalid;
      }
      const onPlans = input.planIds && [...new Set(input.planIds)];
      if (onPlans) {
        const known = await plans();
        if (onPlans.some((x) => !known.some((p) => p.id === x))) return invalid;
        const [used] = await db.all<{ size: string }>(sql`SELECT m.name AS size FROM meal_size_items i
          JOIN meal_sizes m ON m.id = i.meal_size_id AND m.organization_id = i.organization_id AND m.active = 1
          JOIN dish_categories c ON c.organization_id = i.organization_id AND c.key = i.category
          WHERE c.id = ${input.id} AND c.organization_id = ${org} ${onPlans.length ? sql`AND m.plan_id NOT IN ${list(onPlans)}` : sql``} LIMIT 1`);
        if (used) return { ok: false, code: "category_in_use", message: `${used.size} has this category. Keep its plan ticked, or change that meal size first.` };
      }
      const at = Date.now();
      const moves = timeIds ? await moveMenuToTimes(input.id, timeIds, actor, at) : [];
      const [upd] = await atomic(db, () => [
        sql`UPDATE dish_categories SET label = ${input.label}, sort_order = ${input.sortOrder}, tu_unit_size = coalesce(${unit}, tu_unit_size), updated_at = ${Date.now()}, updated_by = ${actor.userId}
          WHERE id = ${input.id} AND organization_id = ${org}`,
        { onlyIfPreviousChanged: 1 as const, query: audit(actor, "category.update", input.id, input) },
        ...(timeIds
          ? [
              ...moves,
              sql`DELETE FROM category_meal_times WHERE category_id = ${input.id} AND organization_id = ${org}`,
              ...timeIds.map((t) => sql`INSERT INTO category_meal_times (id, created_at, created_by, updated_at, updated_by, organization_id, category_id, meal_time_id)
                SELECT ${newId("cmt")}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, id, ${t} FROM dish_categories WHERE id = ${input.id} AND organization_id = ${org}`),
            ]
          : []),
        ...(onPlans
          ? [
              sql`DELETE FROM category_plans WHERE category_id = ${input.id} AND organization_id = ${org}`,
              ...onPlans.map((x) => sql`INSERT INTO category_plans (id, created_at, created_by, updated_at, updated_by, organization_id, category_id, plan_id)
                SELECT ${newId("cpl")}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, id, ${x} FROM dish_categories WHERE id = ${input.id} AND organization_id = ${org}`),
            ]
          : []),
      ]);
      return changed(upd) ? { ok: true } : notFound;
    },

    /** Retire or restore: the flag only, so nothing else on the row can be lost. */
    async setActive({ kind, id, active }: SetActiveInput, actor: Actor): Promise<CatalogResult> {
      // A restore puts a size back on sale, so it passes the same check as a save.
      if (kind === "meal_size" && active) {
        const [own, times, rule] = await Promise.all([
          db.all<{ time: string | null; plan_id: string; tier: string }>(
            sql`SELECT t.id AS time, m.plan_id, m.tier FROM meal_sizes m LEFT JOIN meal_size_items i ON i.meal_size_id = m.id AND i.organization_id = m.organization_id
              LEFT JOIN meal_times t ON t.organization_id = m.organization_id AND t.id IN ${itemTimeIds}
              WHERE m.id = ${id} AND m.organization_id = ${org}`,
          ),
          mealTimes.list(),
          mealTimes.pickRule(),
        ]);
        if (!own.length) return notFound;
        const onSale = times.filter((t) => t.active);
        if (!validPicks(onSale.filter((t) => own.some((i) => i.time === t.id)), rule).length) return { ok: false, code: "no_pick", message: saleHint(rule) };
        if (!(await sizeOffered(own[0].plan_id, own[0].tier, true))) return notOffered;
        if (await slotTaken(own[0].plan_id, own[0].tier, id)) return { ok: false, code: "slot_taken" };
      }
      const { table, column } = FLAGS[kind];
      const [upd] = await atomic(db, () => [
        sql`UPDATE ${sql.identifier(table)} SET ${sql.identifier(column)} = ${active ? 1 : 0}, updated_at = ${Date.now()}, updated_by = ${actor.userId}
          WHERE id = ${id} AND organization_id = ${org}`,
        { onlyIfPreviousChanged: 1 as const, query: audit(actor, `${kind}.update`, id, { active }) },
      ]);
      return changed(upd) ? { ok: true } : notFound;
    },

    async mealSizes(): Promise<MealSizeRow[]> {
      const [sizes, items, kcal] = await Promise.all([
        db.all<{ id: string; key: string; description: string | null; plan_id: string; plan_key: string; plan_name: string; tier: string; size_name: string; meals: string; name: string; base_price: number; active: number }>(
          sql`SELECT m.id, m.key, m.description, m.plan_id, p.key AS plan_key, p.name AS plan_name, m.tier, coalesce(z.name, '') AS size_name, m.composition_key AS meals, m.name, m.base_price, m.active
            FROM meal_sizes m JOIN plans p ON p.id = m.plan_id
            LEFT JOIN portion_sizes z ON z.organization_id = m.organization_id AND z.key = m.tier
            WHERE m.organization_id = ${org} AND m.custom = 0
            ORDER BY p.sort_order, z.sort_order, m.rowid`,
        ),
        db.all<{ id: string; meal_size_id: string; category: string; name: string; label: string | null; tu_amount: number; tu_unit_size: number; times: string | null; on_times: string | null }>(
          sql`SELECT i.id, i.meal_size_id, i.category, i.name, i.label, i.tu_amount, c.tu_unit_size,
              (SELECT group_concat(t.key) FROM meal_times t WHERE t.organization_id = i.organization_id AND t.id IN ${itemTimeIds}) AS times,
              (SELECT group_concat(t.key) FROM meal_times t WHERE t.organization_id = i.organization_id AND t.id IN ${itemTimeIds} AND t.active = 1) AS on_times
            FROM meal_size_items i
            JOIN dish_categories c ON c.organization_id = i.organization_id AND c.key = i.category
            WHERE i.organization_id = ${org} ORDER BY i.sort_order`,
        ),
        dishKcal(),
      ]);
      return sizes.map((s) => {
        const own = items.filter((i) => i.meal_size_id === s.id);
        const timesOf = (i: (typeof own)[number]) => i.times?.split(",") ?? [];
        const portions = own.map((i) => ({ servings: servingsOf(i.tu_amount, i.tu_unit_size), kcal: kcal.get(`${s.plan_id}|${i.category}`) ?? [] }));
        // The whole day has a category's food once for each of its meal times.
        const day = own.flatMap((i, n) => Array<(typeof portions)[number]>(Math.max(1, timesOf(i).length)).fill(portions[n]));
        const [kcalMin, kcalMax] = calorieRange(day);
        return {
          id: s.id,
          key: s.key,
          description: s.description,
          planId: s.plan_id,
          planKey: s.plan_key,
          planName: s.plan_name,
          tier: s.tier,
          sizeName: s.size_name,
          meals: s.meals,
          name: s.name,
          priceAed: s.base_price / 100,
          // The same sum an order of every active meal time is priced by.
          fullDayAed: pickPrice(s.base_price, own.flatMap((i) => (i.times ? timesOf(i) : [""]).map((time) => ({ time, tuAmount: i.tu_amount }))), own.flatMap((i) => i.on_times?.split(",") ?? [])) / 100,
          active: Boolean(s.active),
          kcalMin,
          kcalMax,
          servings: Math.round(day.reduce((t, p) => t + p.servings, 0) * 100) / 100,
          items: own.map((i, n) => ({ id: i.id, category: i.category, label: i.label ?? i.name, gu: i.tu_amount / 100, servings: Math.round(portions[n].servings * 100) / 100, times: timesOf(i), kcal: calorieRange([portions[n]]) })),
        };
      });
    },

    /** What a meal size item can be: any category with the plans it is offered to, and the meal times. */
    async mealSizeOptions(): Promise<MealSizeOptions> {
      const [rows, times, planRows, offered, kcal] = await Promise.all([
        db.all<{ key: string; label: string; tu_unit_size: number; plan_key: string | null }>(
          sql`SELECT c.key, c.label, c.tu_unit_size, p.key AS plan_key FROM dish_categories c
            LEFT JOIN category_plans l ON l.category_id = c.id AND l.organization_id = c.organization_id
            LEFT JOIN plans p ON p.id = l.plan_id
            WHERE c.organization_id = ${org} ORDER BY c.sort_order, c.rowid, p.sort_order`,
        ),
        mealTimes.list(),
        db.all<{ id: string; key: string; name: string; active: number }>(sql`SELECT id, key, name, active FROM plans WHERE organization_id = ${org} ORDER BY sort_order`),
        db.all<{ plan_id: string; key: string; name: string; scale: number }>(
          sql`SELECT s.plan_id, z.key, z.name, z.scale FROM plan_sizes s JOIN portion_sizes z ON z.organization_id = s.organization_id AND z.key = s.size_key AND z.active = 1
            WHERE s.organization_id = ${org} ORDER BY z.sort_order, z.rowid`,
        ),
        dishKcal(),
      ]);
      const categories = new Map<string, MealSizeOptions["categories"][number]>();
      for (const r of rows) {
        const category = categories.get(r.key) ?? { key: r.key, label: r.label, servingsPerGu: r.tu_unit_size / 100, planKeys: [], kcal: {} };
        if (r.plan_key) category.planKeys.push(r.plan_key);
        categories.set(r.key, category);
      }
      for (const c of categories.values()) {
        for (const p of planRows) {
          const own = kcal.get(`${p.id}|${c.key}`);
          if (own?.length) c.kcal[p.key] = [Math.min(...own), Math.max(...own)];
        }
      }
      return {
        categories: [...categories.values()],
        mealTimes: times.map(({ id, key, label }) => ({ id, key, label })),
        plans: planRows.map((r) => ({ ...r, active: Boolean(r.active), sizes: offered.filter((s) => s.plan_id === r.id).map(({ key, name, scale }) => ({ key, name, scale: scale / 100 })) })),
      };
    },

    async updateMealSize(input: UpdateMealSizeInput, actor: Actor): Promise<CatalogResult> {
      const [size] = await db.all<{ name: string; description: string | null; tier: string; plan_id: string; active: number }>(
        sql`SELECT name, description, tier, plan_id, active FROM meal_sizes WHERE id = ${input.id} AND organization_id = ${org}`,
      );
      if (!size) return notFound;
      const planId = input.planId ?? size.plan_id;
      const tier = input.tier ?? size.tier;
      const moved = planId !== size.plan_id || tier !== size.tier;
      const checked = await checkItems(planId, input.items, input.active);
      if (!checked.ok) return checked;
      if (!(await sizeOffered(planId, tier, input.active))) return notOffered;
      // An order cooks from its size's items, by the plan it was sold on.
      if (moved && (await db.all(sql`SELECT 1 AS x FROM orders WHERE organization_id = ${org} AND meal_size_id = ${input.id} LIMIT 1`)).length) {
        return { ok: false, code: "has_orders" };
      }
      // Only a save that takes a slot is checked, so sizes that already share one can still be edited.
      if (input.active && (moved || !size.active) && (await slotTaken(planId, tier, input.id))) return { ok: false, code: "slot_taken" };
      const name = input.name ?? size.name;
      const description = input.description === undefined ? size.description : input.description || null;
      const fils = Math.round(input.priceAed * 100);
      const at = Date.now();
      const [upd] = await atomic(db, () => [
        sql`UPDATE meal_sizes SET name = ${name}, description = ${description}, plan_id = ${planId}, tier = ${tier}, base_price = ${fils}, active = ${input.active ? 1 : 0},
            components = ${JSON.stringify(input.items.map((i) => i.category))}, updated_at = ${at}, updated_by = ${actor.userId}
          WHERE id = ${input.id} AND organization_id = ${org}`,
        { onlyIfPreviousChanged: 1 as const, query: audit(actor, "meal_size.update", input.id, { name, planId, tier, basePrice: fils, active: input.active, items: input.items }) },
        // Nothing points at an item's id, so the list is written afresh.
        sql`DELETE FROM meal_size_items WHERE meal_size_id = ${input.id} AND organization_id = ${org}`,
        ...itemRows(input.id, planId, input.items, checked.labels, actor, at),
      ]);
      return changed(upd) ? { ok: true } : notFound;
    },

    async createMealSize(input: CreateMealSizeInput, actor: Actor): Promise<CatalogResult> {
      const [plan] = await db.all<{ key: string }>(sql`SELECT key FROM plans WHERE id = ${input.planId} AND organization_id = ${org}`);
      if (!plan) return invalid;
      const tier = input.tier;
      const checked = await checkItems(input.planId, input.items, input.active);
      if (!checked.ok) return checked;
      if (!(await sizeOffered(input.planId, tier, input.active))) return notOffered;
      if (input.active && (await slotTaken(input.planId, tier))) return { ok: false, code: "slot_taken" };
      // The key is fixed from here on. A retired size keeps its own, so the next one gets a suffix.
      const base = `${plan.key}-${tier}-full`;
      const [used] = await db.all(sql`SELECT 1 AS x FROM meal_sizes WHERE organization_id = ${org} AND key = ${base}`);
      const key = used ? `${base}-${suffix().toLowerCase()}` : base;
      const id = newId("msz");
      const fils = Math.round(input.priceAed * 100);
      const at = Date.now();
      await atomic(db, () => [
        sql`INSERT INTO meal_sizes (id, created_at, created_by, updated_at, updated_by, organization_id, key, name, description, plan_id, tier, components, base_price, active, composition_key)
          VALUES (${id}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${key}, ${input.name}, ${input.description || null}, ${input.planId}, ${tier},
            ${JSON.stringify(input.items.map((i) => i.category))}, ${fils}, ${input.active ? 1 : 0}, 'full')`,
        audit(actor, "meal_size.create", id, { key, ...input }),
        ...itemRows(id, input.planId, input.items, checked.labels, actor, at),
      ]);
      return { ok: true };
    },

    async dishes(): Promise<CatalogDishRow[]> {
      const [rows, links, recipes] = await Promise.all([
        db.all<{ id: string; code: string; name: string; category: string | null; slot: string; veg: number; region: string | null; description: string | null; image: string | null; cycle_day: number; active: number }>(
          sql`SELECT id, code, name, category, slot, veg, region, description, image, cycle_day, active FROM dishes WHERE organization_id = ${org} ORDER BY cycle_day, code`,
        ),
        db.all<{ dish_id: string; key: string }>(
          sql`SELECT l.dish_id, p.key FROM dish_plans l JOIN plans p ON p.id = l.plan_id WHERE l.organization_id = ${org} ORDER BY p.sort_order`,
        ),
        // Stored grams and per-100 g calories are both ten times the real value, as on the public menu.
        db.all<{ dish_id: string; plan_key: string; kcal: number; lines: number }>(
          sql`SELECT r.dish_id, r.plan_key, SUM(r.grams_m * i.kcal) / 10000.0 AS kcal, COUNT(*) AS lines FROM recipe_lines r
            JOIN ingredients i ON i.id = r.ingredient_id
            WHERE r.organization_id = ${org} AND r.grams_m > 0 GROUP BY r.dish_id, r.plan_key`,
        ),
      ]);
      const keys = new Map<string, string[]>();
      for (const l of links) keys.set(l.dish_id, [...(keys.get(l.dish_id) ?? []), l.key]);
      const made = new Map<string, CatalogDishRow["recipes"]>();
      for (const r of recipes) made.set(r.dish_id, { ...made.get(r.dish_id), [r.plan_key]: { kcal: Math.round(r.kcal), lines: r.lines } });
      return rows.map(({ cycle_day, ...r }) => {
        const planKeys = keys.get(r.id) ?? [];
        const own = made.get(r.id) ?? {};
        return { ...r, veg: Boolean(r.veg), cycleDay: cycle_day, active: Boolean(r.active), planKeys, recipes: own, ...recipeSummary(planKeys, own) };
      });
    },

    /** A dish made in the app: outside the cycle until given a cycle day, and on no plan until it has a recipe. */
    async createDish(input: CreateDishInput, actor: Actor): Promise<{ ok: true; id: string; code: string } | Refusal> {
      if (!(await categoryKeys()).has(input.category) || (await retiredCategory(input.category)) || !(await cycleDayFits(input.cycleDay))) return invalid;
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const id = newId("dsh");
        const code = newCode();
        const at = Date.now();
        const [inserted] = await atomic(db, () => [
          sql`INSERT INTO dishes (id, created_at, created_by, updated_at, updated_by, organization_id, code, cycle_day, slot, category, option, name, veg, region, description, image)
            VALUES (${id}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${code}, ${input.cycleDay ?? 0}, '', ${input.category}, '', ${input.name}, ${input.veg ? 1 : 0},
              ${input.region || null}, ${input.description || null}, ${input.image ?? null})
            ON CONFLICT(organization_id, code) DO NOTHING`,
          { onlyIfPreviousChanged: 1 as const, query: audit(actor, "dish.create", id, { ...input, code }) },
        ]);
        if (changed(inserted)) return { ok: true, id, code };
      }
      throw new Error("no free dish code");
    },

    async updateDish(input: UpdateDishInput, actor: Actor): Promise<CatalogResult> {
      const dish = await dishOf(input.id);
      if (!dish) return notFound;
      // A dish already in a retired category keeps it; none moves into one.
      if (!(await categoryKeys()).has(input.category) || (input.category !== dish.category && (await retiredCategory(input.category))) || !(await cycleDayFits(input.cycleDay))) return invalid;
      const [used, vegPlans] = await Promise.all([
        db.all<{ veg: number }>(sql`SELECT DISTINCT i.veg FROM recipe_lines r JOIN ingredients i ON i.id = r.ingredient_id
          WHERE r.dish_id = ${input.id} AND r.organization_id = ${org}`),
        db.all<{ id: string }>(sql`SELECT p.id FROM dish_plans l JOIN plans p ON p.id = l.plan_id
          WHERE l.dish_id = ${input.id} AND l.organization_id = ${org} AND p.veg_only = 1`),
      ]);
      const check = vegCheck(vegPlans.length > 0, input.veg, used.map((i) => ({ veg: Boolean(i.veg) })));
      if (!check.ok) return { ok: false, code: check.reason };
      const [upd] = await atomic(db, () => [
        sql`UPDATE dishes SET name = ${input.name}, category = ${input.category}, veg = ${input.veg ? 1 : 0}, region = ${input.region || null},
            description = ${input.description || null}, image = ${input.image ?? null}, cycle_day = COALESCE(${input.cycleDay ?? null}, cycle_day), active = ${input.active ? 1 : 0}, updated_at = ${Date.now()}, updated_by = ${actor.userId}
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

    /** One plan's lines of a dish, to pre-fill another recipe. `gramsM` is real grams at Medium; empty for another kitchen's dish. */
    async recipeSource(input: RecipeSourceInput): Promise<RecipeSourceLine[]> {
      const rows = await db.all<{ ingredient_id: string; name: string; role: string; grams_m: number; active: number }>(
        sql`SELECT r.ingredient_id, i.name, r.role, r.grams_m, i.active FROM recipe_lines r
          JOIN dishes d ON d.id = r.dish_id AND d.organization_id = ${org}
          JOIN ingredients i ON i.id = r.ingredient_id AND i.organization_id = ${org}
          WHERE r.organization_id = ${org} AND r.dish_id = ${input.dishId} AND r.plan_key = ${input.planKey}
          ORDER BY r.sort_order`,
      );
      return rows.map((r) => ({ ingredientId: r.ingredient_id, name: r.name, role: r.role, gramsM: r.grams_m / 10, retired: !r.active }));
    },

    /** Every dish with a recipe, with the plans that have one, in plan order. */
    async recipeDishes(): Promise<RecipeDish[]> {
      const rows = await db.all<{ id: string; code: string; name: string; plan_key: string }>(
        sql`SELECT d.id, d.code, d.name, r.plan_key FROM recipe_lines r
          JOIN dishes d ON d.id = r.dish_id AND d.organization_id = ${org}
          LEFT JOIN plans p ON p.key = r.plan_key AND p.organization_id = ${org}
          WHERE r.organization_id = ${org}
          GROUP BY d.id, r.plan_key ORDER BY d.name, d.code, p.sort_order`,
      );
      const made = new Map<string, RecipeDish>();
      for (const r of rows) {
        const d = made.get(r.id) ?? { id: r.id, code: r.code, name: r.name, planKeys: [] };
        d.planKeys.push(r.plan_key);
        made.set(r.id, d);
      }
      return [...made.values()];
    },

    /** Replaces a dish's lines for one plan. No lines takes the dish off that plan. */
    async saveRecipe(input: RecipeInput, actor: Actor): Promise<CatalogResult> {
      const dish = await dishOf(input.dishId);
      if (!dish) return notFound;
      const [all, ingredients] = await Promise.all([
        plans(),
        db.all<{ id: string; veg: number }>(sql`SELECT id, veg FROM ingredients WHERE organization_id = ${org}`),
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
          // grams_s and grams_l are unused: every portion size is worked out from grams_m.
          return sql`INSERT INTO recipe_lines (id, created_at, created_by, updated_at, updated_by, organization_id, dish_id, plan_key, role, ingredient_id, grams_s, grams_m, grams_l, sort_order)
            VALUES (${newId("rcl")}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${input.dishId}, ${plan.key}, ${l.role}, ${l.ingredientId},
              ${grams}, ${grams}, ${grams}, ${i + 1})`;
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
