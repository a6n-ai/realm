import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import { round, totals } from "../kitchen/nutrition";
import { allMeals } from "../subscribe/choices";
import { publicOffer } from "../subscribe/public";
import type { PlanBadgeData } from "./plan-badge";
import { createCatalogService } from "./service";

// What anyone on the internet may read about a dish. Every field is picked by hand: recipes also
// hold gram weights, buying prices and yields, and none of those leave the server.

export type PublicDish = {
  slug: string;
  name: string;
  veg: boolean;
  region: string | null;
  description: string | null;
  /** A picture link staff set on the dish. */
  image: string | null;
  category: string;
  categoryLabel: string;
  planKeys: string[];
  /** Menu wording, heaviest first: everything in any of the plans' recipes. */
  ingredients: string[];
  /** Only for a dish whose plans do not all use the same ingredients. */
  planIngredients?: Record<string, string[]>;
  /** Plan key to [kcal, protein g] for one medium serving. */
  nutrition: Record<string, [number, number]>;
};
export type PublicRecipe = { planKey: string; planName: string; ingredients: string[]; kcal: number; protein: number; carbs: number; fat: number; fibre: number };
export type PublicDishDetail = PublicDish & { recipes: PublicRecipe[]; related: PublicDish[] };

// shortcut: the address comes from the name, so a rename moves the page; add a slug column once search engines have indexed them.
export const slugify = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

// A dish on no live plan cannot be ordered, so it is not shown. Its recipe for a plan it is not on is not shown either.
const onSale = (org: string) => sql`FROM dishes d
  JOIN dish_categories c ON c.organization_id = d.organization_id AND c.key = d.category AND c.enabled = 1
  JOIN dish_plans l ON l.dish_id = d.id
  JOIN plans p ON p.id = l.plan_id AND p.active = 1
  WHERE d.organization_id = ${org} AND d.active = 1`;

const unique = (xs: string[]) => [...new Set(xs)];
const label = sql`COALESCE(NULLIF(TRIM(i.menu_wording), ''), i.name)`;

async function list(db: CrmDb, org: string): Promise<(PublicDish & { id: string })[]> {
  const [rows, parts] = await Promise.all([
    db.all<{ id: string; code: string; name: string; veg: number; region: string | null; description: string | null; image: string | null; category: string; category_label: string; plan_key: string }>(
      sql`SELECT d.id, d.code, d.name, d.veg, d.region, d.description, d.image, d.category, c.label AS category_label, p.key AS plan_key
        ${onSale(org)} ORDER BY c.sort_order, d.name, d.code, p.sort_order`,
    ),
    db.all<{ dish_id: string; plan_key: string; label: string; grams: number; kcal: number; protein: number }>(
      // Stored grams and per-100 g macros are both ten times the real value.
      sql`SELECT r.dish_id, p.key AS plan_key, ${label} AS label, MAX(r.grams_m) AS grams,
          SUM(r.grams_m * i.kcal) / 10000.0 AS kcal, SUM(r.grams_m * i.protein) / 10000.0 AS protein FROM recipe_lines r
        JOIN ingredients i ON i.id = r.ingredient_id
        JOIN plans p ON p.organization_id = r.organization_id AND p.key = r.plan_key AND p.active = 1
        JOIN dish_plans l ON l.dish_id = r.dish_id AND l.plan_id = p.id
        WHERE r.organization_id = ${org} AND r.grams_m > 0
        GROUP BY r.dish_id, p.key, label ORDER BY r.dish_id, grams DESC, label`,
    ),
  ]);
  // Rows come heaviest first, so both the merged list and each plan's list keep that order.
  const recipes = new Map<string, { all: Set<string>; plans: Record<string, string[]>; sums: Record<string, [number, number]> }>();
  for (const p of parts) {
    const dish = recipes.get(p.dish_id) ?? { all: new Set<string>(), plans: {}, sums: {} };
    dish.all.add(p.label);
    (dish.plans[p.plan_key] ??= []).push(p.label);
    const sum = (dish.sums[p.plan_key] ??= [0, 0]);
    sum[0] += p.kcal;
    sum[1] += p.protein;
    recipes.set(p.dish_id, dish);
  }

  const dishes = new Map<string, PublicDish & { id: string; code: string }>();
  for (const { plan_key, category_label, veg, ...r } of rows) {
    const dish = dishes.get(r.id);
    if (dish) dish.planKeys.push(plan_key);
    else dishes.set(r.id, { ...r, veg: Boolean(veg), categoryLabel: category_label, slug: slugify(r.name), planKeys: [plan_key], ingredients: [...(recipes.get(r.id)?.all ?? [])], nutrition: {} });
  }
  // A plan's list is a part of the merged one, so a shorter list is a different recipe (or none at all).
  for (const d of dishes.values()) {
    const own = (plan: string) => recipes.get(d.id)?.plans[plan] ?? [];
    if (d.planKeys.some((plan) => own(plan).length !== d.ingredients.length)) d.planIngredients = Object.fromEntries(d.planKeys.map((plan) => [plan, own(plan)]));
    d.nutrition = Object.fromEntries(Object.entries(recipes.get(d.id)?.sums ?? {}).map(([plan, [kcal, protein]]) => [plan, [round(kcal), round(protein)]]));
  }
  // Two dishes with one name: the older code keeps the clean address.
  const taken = new Set<string>();
  for (const d of [...dishes.values()].sort((a, b) => a.code.localeCompare(b.code))) {
    if (taken.has(d.slug)) d.slug = `${d.slug}-${slugify(d.code)}`;
    taken.add(d.slug);
  }
  return [...dishes.values()];
}

const publicFields = ({ slug, name, veg, region, description, image, category, categoryLabel, planKeys, ingredients, planIngredients, nutrition }: PublicDish): PublicDish => ({
  slug,
  name,
  veg,
  region,
  description,
  image,
  category,
  categoryLabel,
  planKeys,
  ingredients,
  planIngredients,
  nutrition,
});

export async function publicDishes(db: CrmDb, org: string): Promise<PublicDish[]> {
  return (await list(db, org)).map(publicFields);
}

/** Null for an unknown, retired or unsellable dish. */
export async function publicDish(db: CrmDb, org: string, slug: string): Promise<PublicDishDetail | null> {
  const all = await list(db, org);
  const dish = all.find((d) => d.slug === slug);
  if (!dish) return null;
  const rows = await db.all<{ plan_key: string; plan_name: string; grams_m: number; label: string; kcal: number; protein: number; carbs: number; fat: number; fibre: number }>(
    sql`SELECT p.key AS plan_key, p.name AS plan_name, r.grams_m, ${label} AS label, i.kcal, i.protein, i.carbs, i.fat, i.fibre FROM recipe_lines r
      JOIN ingredients i ON i.id = r.ingredient_id
      JOIN plans p ON p.organization_id = r.organization_id AND p.key = r.plan_key AND p.active = 1
      JOIN dish_plans l ON l.dish_id = r.dish_id AND l.plan_id = p.id
      WHERE r.organization_id = ${org} AND r.dish_id = ${dish.id} AND r.grams_m > 0
      ORDER BY p.sort_order, r.grams_m DESC, r.sort_order`,
  );
  const byPlan = new Map<string, typeof rows>();
  for (const r of rows) byPlan.set(r.plan_key, [...(byPlan.get(r.plan_key) ?? []), r]);
  const recipes = [...byPlan.values()].map((lines) => {
    // totals() also works out a buying cost; it is dropped here and never returned.
    const t = totals(lines.map((l) => ({ gramsM: l.grams_m, ingredient: { ...l, buyPerKg: 0, yield: 1000 } })));
    return {
      planKey: lines[0].plan_key,
      planName: lines[0].plan_name,
      ingredients: unique(lines.map((l) => l.label)),
      kcal: round(t.kcal),
      protein: round(t.protein),
      carbs: round(t.carbs),
      fat: round(t.fat),
      fibre: round(t.fibre),
    };
  });
  const mine = new Set(dish.ingredients);
  const shared = (d: PublicDish) => d.ingredients.filter((i) => mine.has(i)).length;
  const related = all
    .filter((d) => d.id !== dish.id && d.category === dish.category && d.planKeys.some((p) => dish.planKeys.includes(p)))
    .sort((a, b) => shared(b) - shared(a))
    .slice(0, 6)
    .map(publicFields);
  return { ...publicFields(dish), recipes, related };
}

/** `priceAed` and `kcal` are with every meal picked; `fromAed` is the cheapest pick. All per delivery day. */
export type PublicSize = { id: string; name: string; tier: string; sizeName: string; scale: number; meals: string[]; priceAed: number; fromAed: number; kcal: [number, number] };
export type PublicPlan = PlanBadgeData & {
  key: string;
  name: string;
  description: string | null;
  image: string | null;
  /** Daily targets by portion size key. */
  kcal: Record<string, number>;
  protein: Record<string, number | null>;
  fromAed: number | null;
  sizes: PublicSize[];
};

/** Plans on sale, with the same sizes and prices the plan stepper sells. */
export async function publicPlans(db: CrmDb, org: string, now: () => number = Date.now): Promise<PublicPlan[]> {
  const [offer, rows] = await Promise.all([publicOffer(db, org, now), createCatalogService(db, org).staffPlans()]);
  return rows
    .filter((p) => p.active)
    .map(({ key, name, description, image, tagLabel, tagColor, sizes: targets }) => {
      const sizes = offer.sizes
        .filter((s) => s.planKey === key)
        .map((s) => ({
          id: s.id,
          name: s.name,
          tier: s.tier,
          sizeName: s.sizeName,
          scale: s.scale,
          meals: s.times.map((t) => t.label),
          priceAed: s.priceAed,
          fromAed: Math.min(...Object.values(s.prices)),
          kcal: s.kcal[allMeals(s)] ?? [0, 0],
        }));
      const kcal = Object.fromEntries(targets.map((t) => [t.key, t.kcal]));
      const protein = Object.fromEntries(targets.map((t) => [t.key, t.protein]));
      return { key, name, description, image, tagLabel, tagColor, kcal, protein, sizes, fromAed: sizes.length ? Math.min(...sizes.map((s) => s.fromAed)) : null };
    });
}
