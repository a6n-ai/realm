// Pure: turns the owner's workbook (sheet name -> rows of cells) into D1 statements.
// For an empty catalogue only: after the first import the app owns dishes, recipes and meal sizes.
// Settings, plans, ingredients and plan lengths upsert on their keys so ids are kept; the CATALOGUE_TABLES rows are
// plain inserts that look their ids up by key.
import { nanoid } from "nanoid";
import { vegCheck } from "../../src/lib/catalog/veg.ts";
import { calorieRange, type Line, servingsOf, totals } from "../../src/lib/kitchen/nutrition.ts";

type Cell = string | number | boolean | Date | null | undefined;

// SheetJS builds dates at local midnight, so toISOString() slips a day east of UTC.
export const cellDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export type Sheets = Record<string, Cell[][]>;

const quote = (v: string) => `'${v.replaceAll("'", "''")}'`;
const str = (v: Cell) => (v === null || v === undefined ? "NULL" : quote(String(v).trim()));
const num = (v: Cell) => Number(v ?? 0);
const x10 = (v: Cell) => Math.round(num(v) * 10);
const id = (prefix: string) => quote(`${prefix}_${nanoid()}`);

/** "WEIGHT LOSS" -> "weight-loss", the key the public site already uses. */
export const planKey = (name: string) => name.trim().toLowerCase().replace(/\s+/g, "-");
/** "All four plans" | "Vegetarian only" | "Balanced · Weight Loss · Muscle Gain" -> plan keys. */
export function offeredTo(text: string, allPlans: string[]): string[] {
  const t = text.trim();
  if (/^all\b/i.test(t)) return allPlans;
  const keys = t.replace(/\bonly$/i, "").split("·").map((p) => planKey(p)).filter(Boolean);
  const unknown = keys.filter((k) => !allPlans.includes(k));
  if (keys.length === 0 || unknown.length) throw new Error(`unknown "Offered to": "${text}"`);
  return keys;
}
const isVeg = (v: Cell) => String(v).trim().toUpperCase() === "VEG";

/** Data rows under the header row whose first cell is `firstHeader`. */
function table(sheets: Sheets, sheet: string, firstHeader: string) {
  const rows = sheets[sheet];
  if (!rows) throw new Error(`sheet "${sheet}" is missing`);
  const at = rows.findIndex((r) => String(r[0] ?? "").trim() === firstHeader);
  if (at < 0) throw new Error(`sheet "${sheet}" has no "${firstHeader}" header`);
  const header = rows[at].map((h) => String(h ?? "").trim());
  return { header, rows: rows.slice(at + 1).filter((r) => r[0] !== null && r[0] !== undefined && String(r[0]).trim() !== "") };
}

/** What a failed or repeated import has to clear, in an order the foreign keys allow. */
export const CATALOGUE_TABLES = ["meal_size_items", "meal_sizes", "dish_plans", "recipe_lines", "dishes", "category_plans", "dish_categories", "food_categories", "meal_times"] as const;

// Keys follow the workbook's meal codes. unitSize is servings in one GU and gu a medium meal's size, both x100.
const CATEGORIES = [
  { code: "BF", key: "breakfast", label: "Breakfast", unitSize: 50, gu: 200, icon: "sunrise", main: 0 },
  { code: "S1", key: "mid_morning", label: "Mid-morning", unitSize: 100, gu: 100, icon: "cookie", main: 0 },
  { code: "LN", key: "lunch", label: "Lunch", unitSize: 50, gu: 200, icon: "sun", main: 1 },
  { code: "S2", key: "evening_snack", label: "Evening snack", unitSize: 100, gu: 100, icon: "cookie", main: 0 },
  { code: "DN", key: "dinner", label: "Dinner", unitSize: 50, gu: 200, icon: "moon", main: 1 },
] as const;
// Plan lengths in delivery days.
const DURATIONS = [
  { days: 3, label: "Trial" },
  { days: 6, label: "1 week" },
  { days: 26, label: "1 month" },
  { days: 52, label: "2 months" },
];
type Category = (typeof CATEGORIES)[number]["key"];
// The portion sizes a first import creates; afterwards the owner edits them in Settings.
const SEED_SIZES = [
  { code: "S", key: "small", name: "Small", setting: "Tier factor – S", fallback: 0.85 },
  { code: "M", key: "medium", name: "Medium", setting: "Tier factor – M", fallback: 1 },
  { code: "L", key: "large", name: "Large", setting: "Tier factor – L", fallback: 1.15 },
] as const;
const SETTINGS: Record<string, string> = {
  "Packaging cost / day": "packagingPerDay",
  "Kitchen waste & trim %": "wastePct",
  "Delivery cost / day": "deliveryPerDay",
  "Direct kitchen labour": "labourPerDay",
  "Target food-cost %": "targetFoodCostPct",
  "Days in a plan cycle": "daysInPlanCycle",
  "Menu cycle start date": "cycleStart",
  "Planning horizon (days": "horizonDays",
};

export function kitchenSql(sheets: Sheets, orgId: string, now: number): { statements: string[]; counts: Record<string, number> } {
  const org = quote(orgId);
  const out: string[] = [];
  const stamp = `${now}, ${now}`;

  // Settings: the Costing sheet's assumptions block.
  const settings: Record<string, number | string> = {};
  for (const r of sheets["Costing & Pricing"] ?? []) {
    const label = String(r[0] ?? "");
    const key = Object.entries(SETTINGS).find(([l]) => label.startsWith(l))?.[1];
    if (key) settings[key] = r[1] instanceof Date ? cellDate(r[1]) : num(r[1]);
  }
  out.push(`INSERT INTO kitchen_settings (id, created_at, updated_at, organization_id, data) VALUES (${id("kst")}, ${stamp}, ${org}, ${quote(JSON.stringify(settings))})
    ON CONFLICT(organization_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`);

  // Plans: blurbs from READ ME, targets from Daily Check, prices from Costing & Pricing.
  const blurb = new Map((sheets["READ ME"] ?? []).filter((r) => r[0] && r[1]).map((r) => [String(r[0]).trim(), String(r[1]).trim()]));
  const targets = new Map<string, { kcal: number; protein: number }>();
  for (const r of table(sheets, "Daily Check", "Plan").rows) targets.set(`${r[0]}|${r[1]}`, { kcal: num(r[2]), protein: num(r[3]) });
  const prices = new Map<string, number>();
  const costing = table(sheets, "Costing & Pricing", "Plan");
  const priceCol = costing.header.indexOf("Recommended price/day");
  for (const r of costing.rows) if (["S", "M", "L"].includes(String(r[1]))) prices.set(`${r[0]}|${r[1]}`, num(r[priceCol]));
  const planNames = [...new Set([...targets.keys()].map((k) => k.split("|")[0]))];
  planNames.forEach((name, i) => {
    const t = (tier: string) => targets.get(`${name}|${tier}`);
    const fils = (tier: string) => Math.round((prices.get(`${name}|${tier}`) ?? 0) * 100);
    const title = name.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
    out.push(`INSERT INTO plans (id, created_at, updated_at, organization_id, key, name, description, veg_only, kcal_s, kcal_m, kcal_l, protein_s, protein_m, protein_l, price_s, price_m, price_l, sort_order)
      VALUES (${id("pln")}, ${stamp}, ${org}, ${quote(planKey(name))}, ${quote(title)}, ${str(blurb.get(name))}, ${name === "VEGETARIAN" ? 1 : 0},
        ${t("S")?.kcal ?? 0}, ${t("M")?.kcal ?? 0}, ${t("L")?.kcal ?? 0}, ${t("S")?.protein ?? "NULL"}, ${t("M")?.protein ?? "NULL"}, ${t("L")?.protein ?? "NULL"},
        ${fils("S")}, ${fils("M")}, ${fils("L")}, ${i})
      ON CONFLICT(organization_id, key) DO UPDATE SET name = excluded.name, description = excluded.description, veg_only = excluded.veg_only,
        kcal_s = excluded.kcal_s, kcal_m = excluded.kcal_m, kcal_l = excluded.kcal_l, protein_s = excluded.protein_s, protein_m = excluded.protein_m,
        protein_l = excluded.protein_l, price_s = excluded.price_s, price_m = excluded.price_m, price_l = excluded.price_l, sort_order = excluded.sort_order,
        updated_at = excluded.updated_at`);
  });

  // Portion sizes and each plan's targets. Both only fill what is missing, so the owner's edits survive a reimport.
  const factor = (label: string) => num((sheets["Costing & Pricing"] ?? []).find((r) => String(r[0] ?? "").startsWith(label))?.[1]);
  out.push(`INSERT INTO portion_sizes (id, created_at, updated_at, organization_id, key, name, scale, sort_order)
    SELECT v.* FROM (VALUES ${SEED_SIZES.map((s, i) => `(${id("psz")}, ${stamp}, ${org}, '${s.key}', '${s.name}', ${Math.round((factor(s.setting) || s.fallback) * 100)}, ${i})`).join(", ")}) v
    WHERE NOT EXISTS (SELECT 1 FROM portion_sizes WHERE organization_id = ${org})`);
  const planSizes = [...targets].map(([k, t]) => {
    const [name, code] = k.split("|");
    const size = SEED_SIZES.find((s) => s.code === code);
    if (!size) throw new Error(`Daily Check has an unknown tier "${code}" for ${name}`);
    return `(${id("pls")}, ${stamp}, ${org}, ${quote(planKey(name))}, '${size.key}', ${t.kcal}, ${t.protein})`;
  });
  out.push(`INSERT INTO plan_sizes (id, created_at, updated_at, organization_id, plan_id, size_key, kcal, protein)
    SELECT v.column1, v.column2, v.column3, v.column4, p.id, v.column6, v.column7, v.column8 FROM (VALUES ${planSizes.join(", ")}) v
    JOIN plans p ON p.organization_id = v.column4 AND p.key = v.column5
    JOIN portion_sizes z ON z.organization_id = v.column4 AND z.key = v.column6
    WHERE NOT EXISTS (SELECT 1 FROM plan_sizes x WHERE x.plan_id = p.id)`);

  // Ingredients.
  const ing = table(sheets, "Ingredients", "Key").rows;
  for (const r of ing) {
    out.push(`INSERT INTO ingredients (id, created_at, updated_at, organization_id, key, name, "group", veg, kcal, protein, carbs, fat, fibre, buy_per_kg, yield, menu_wording)
      VALUES (${id("ing")}, ${stamp}, ${org}, ${str(r[0])}, ${str(r[1])}, ${str(r[2])}, ${isVeg(r[3]) ? 1 : 0}, ${x10(r[4])}, ${x10(r[5])}, ${x10(r[6])}, ${x10(r[7])}, ${x10(r[8])},
        ${Math.round(num(r[9]) * 100)}, ${Math.round(num(r[10]) * 1000)}, ${str(r[12])})
      ON CONFLICT(organization_id, key) DO UPDATE SET name = excluded.name, "group" = excluded."group", veg = excluded.veg, kcal = excluded.kcal,
        protein = excluded.protein, carbs = excluded.carbs, fat = excluded.fat, fibre = excluded.fibre, buy_per_kg = excluded.buy_per_kg,
        yield = excluded.yield, menu_wording = excluded.menu_wording, updated_at = excluded.updated_at`);
  }

  // Who each dish is offered to, from the 14-Day Calendar (keyed by day, meal and option).
  const allPlans = planNames.map(planKey);
  const offered = new Map<string, string[]>();
  for (const r of table(sheets, "14-Day Calendar", "Day").rows) {
    if (typeof r[0] !== "number") continue; // "DAY 1" divider rows
    offered.set(`${r[0]}|${String(r[1]).trim()}|${String(r[2]).trim()}`, offeredTo(String(r[6] ?? ""), allPlans));
  }

  // Dishes, from the Master Meal Sheet (one row per dish).
  const dishes = table(sheets, "Master Meal Sheet", "Dish ID").rows;
  const planDishes: { code: string; plan: string; category: Category }[] = [];
  for (const r of dishes) {
    const code = String(r[0]).trim();
    const slot = code.split("-")[1] ?? "";
    const to = offered.get(`${num(r[1])}|${String(r[2]).trim()}|${String(r[3]).trim()}`);
    if (!to) throw new Error(`dish ${code} is not in the 14-Day Calendar`);
    // The owner's rule: a vegetarian plan is never served a non-veg dish.
    if (!vegCheck(to.includes("vegetarian"), isVeg(r[5])).ok) throw new Error(`non-veg dish ${code} is offered to the Vegetarian plan`);
    const category = CATEGORIES.find((c) => c.code === slot)?.key;
    if (!category) throw new Error(`dish ${code} has an unknown meal code "${slot}"`);
    out.push(`INSERT INTO dishes (id, created_at, updated_at, organization_id, code, cycle_day, slot, category, option, name, veg, region, description, offered_to)
      VALUES (${id("dsh")}, ${stamp}, ${org}, ${quote(code)}, ${num(r[1])}, ${quote(slot)}, ${quote(category)}, ${str(r[3])}, ${str(r[4])}, ${isVeg(r[5]) ? 1 : 0}, ${str(r[6])}, ${str(r[7])}, ${quote(JSON.stringify(to))})`);
    for (const plan of to) planDishes.push({ code, plan, category });
  }

  // Recipe lines, in batches (D1 caps a statement at 100 KB).
  const lines = table(sheets, "Recipe Lines", "Dish ID").rows;
  const sort = new Map<string, number>();
  for (let i = 0; i < lines.length; i += 150) {
    const values = lines.slice(i, i + 150).map((r) => {
      const k = `${r[0]}|${r[6]}`;
      sort.set(k, (sort.get(k) ?? 0) + 1);
      return `(${id("rcl")}, ${stamp}, ${org}, ${str(r[0])}, ${quote(planKey(String(r[6])))}, ${str(r[7])}, ${str(r[8])}, ${x10(r[10])}, ${x10(r[11])}, ${x10(r[12])}, ${sort.get(k)})`;
    });
    out.push(`INSERT INTO recipe_lines (id, created_at, updated_at, organization_id, dish_id, plan_key, role, ingredient_id, grams_s, grams_m, grams_l, sort_order)
      SELECT v.column1, v.column2, v.column3, v.column4, d.id, v.column6, v.column7, g.id, v.column9, v.column10, v.column11, v.column12
      FROM (VALUES ${values.join(", ")}) v
      JOIN dishes d ON d.organization_id = v.column4 AND d.code = v.column5
      JOIN ingredients g ON g.organization_id = v.column4 AND g.key = v.column8`);
  }

  // Categories. One food category; every plan has all five dish categories.
  const batched = (rows: string[], statement: (values: string) => string) => {
    for (let i = 0; i < rows.length; i += 150) out.push(statement(rows.slice(i, i + 150).join(", ")));
  };
  out.push(`INSERT INTO food_categories (id, created_at, updated_at, organization_id, key, name, template)
    VALUES (${id("fct")}, ${stamp}, ${org}, 'tiffin', 'Indian', 'tiffin')`);
  CATEGORIES.forEach((c, i) => {
    out.push(`INSERT INTO dish_categories (id, created_at, updated_at, organization_id, key, label, enabled, selectable, sort_order, tu_unit_type, tu_unit_size, tu_unit_label)
      VALUES (${id("slt")}, ${stamp}, ${org}, '${c.key}', '${c.label}', 1, 1, ${i}, 'count', ${c.unitSize}, 'serving')`);
    out.push(`INSERT INTO meal_times (id, created_at, updated_at, organization_id, key, label, icon, sort_order, main)
      VALUES (${id("mtm")}, ${stamp}, ${org}, '${c.key}', '${c.label}', '${c.icon}', ${i}, ${c.main})`);
  });
  for (const d of DURATIONS) {
    out.push(`INSERT INTO duration_packages (id, created_at, updated_at, organization_id, days, label)
      VALUES (${id("dur")}, ${stamp}, ${org}, ${d.days}, '${d.label}')
      ON CONFLICT(organization_id, days) DO UPDATE SET label = excluded.label, updated_at = excluded.updated_at`);
  }
  batched(
    allPlans.flatMap((plan) => CATEGORIES.map((c) => `(${id("cpl")}, ${stamp}, ${org}, '${c.key}', ${quote(plan)})`)),
    (values) => `INSERT INTO category_plans (id, created_at, updated_at, organization_id, category_id, plan_id)
      SELECT v.column1, v.column2, v.column3, v.column4, c.id, p.id FROM (VALUES ${values}) v
      JOIN dish_categories c ON c.organization_id = v.column4 AND c.key = v.column5
      JOIN plans p ON p.organization_id = v.column4 AND p.key = v.column6`,
  );
  batched(
    planDishes.map((d) => `(${id("dpl")}, ${stamp}, ${org}, ${quote(d.code)}, ${quote(d.plan)})`),
    (values) => `INSERT INTO dish_plans (id, created_at, updated_at, organization_id, dish_id, plan_id)
      SELECT v.column1, v.column2, v.column3, v.column4, d.id, p.id FROM (VALUES ${values}) v
      JOIN dishes d ON d.organization_id = v.column4 AND d.code = v.column5
      JOIN plans p ON p.organization_id = v.column4 AND p.key = v.column6`,
  );

  // Meal sizes: one per plan x tier, holding all five meal times at the workbook's price.
  // A part-day pick is priced at order time from the fixed daily costs, so the workbook must have them.
  for (const key of ["packagingPerDay", "deliveryPerDay", "labourPerDay"]) {
    if (typeof settings[key] !== "number") throw new Error(`Costing & Pricing has no ${key}`);
  }
  const macros = new Map(ing.map((r) => [String(r[0]).trim(), { kcal: x10(r[4]), protein: x10(r[5]), carbs: x10(r[6]), fat: x10(r[7]), fibre: x10(r[8]), veg: isVeg(r[3]), buyPerKg: Math.round(num(r[9]) * 100), yield: Math.round(num(r[10]) * 1000) }]));
  const recipes = new Map<string, Line[]>();
  for (const r of lines) {
    const ingredient = macros.get(String(r[8]).trim());
    if (!ingredient) continue;
    const key = `${String(r[0]).trim()}|${planKey(String(r[6]))}`;
    const recipe = recipes.get(key) ?? [];
    recipe.push({ gramsM: x10(r[11]), ingredient });
    recipes.set(key, recipe);
  }
  for (const r of dishes) {
    const code = String(r[0]).trim();
    for (const plan of allPlans) {
      const used = (recipes.get(`${code}|${plan}`) ?? []).map((l) => l.ingredient as Line["ingredient"] & { veg: boolean });
      if (!vegCheck(false, isVeg(r[5]), used).ok) throw new Error(`vegetarian dish ${code} has a non-vegetarian ingredient`);
    }
  }

  // Calories of one serving of each of a plan's dishes of a category.
  const kcalOf = (plan: string, category: Category) =>
    planDishes.filter((d) => d.plan === plan && d.category === category).map((d) => totals(recipes.get(`${d.code}|${plan}`) ?? []).kcal);

  const sizes: string[] = [];
  const items: string[] = [];
  for (const name of planNames) {
    const plan = planKey(name);
    const title = name.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
    for (const tier of SEED_SIZES) {
      const price = prices.get(`${name}|${tier.code}`);
      if (!price) throw new Error(`Costing & Pricing has no price for ${name} ${tier.code}`);
      const amount = (gu: number) => Math.round(gu * tier.fallback);
      const key = `${plan}-${tier.key}-full`;
      const [kcalMin, kcalMax] = calorieRange(
        CATEGORIES.map((c) => ({ servings: servingsOf(amount(c.gu), c.unitSize), kcal: kcalOf(plan, c.key) })),
      );
      sizes.push(`(${id("msz")}, ${stamp}, ${org}, ${quote(key)}, ${quote(`${title} ${tier.name}`)}, ${quote(plan)}, '${tier.key}', ${quote(JSON.stringify(CATEGORIES.map((c) => c.key)))}, ${kcalMin}, ${kcalMax}, ${Math.round(price * 100)}, 'full')`);
      CATEGORIES.forEach((c, i) => {
        items.push(`(${id("msi")}, ${stamp}, ${org}, ${quote(key)}, '${c.label}', '${c.key}', ${amount(c.gu)}, ${i})`);
      });
    }
  }
  batched(
    sizes,
    (values) => `INSERT INTO meal_sizes (id, created_at, updated_at, organization_id, key, name, plan_id, tier, components, kcal_min, kcal_max, base_price, composition_key)
      SELECT v.column1, v.column2, v.column3, v.column4, v.column5, v.column6, p.id, v.column8, v.column9, v.column10, v.column11, v.column12, v.column13
      FROM (VALUES ${values}) v JOIN plans p ON p.organization_id = v.column4 AND p.key = v.column7
      JOIN plan_sizes s ON s.plan_id = p.id AND s.size_key = v.column8
      JOIN portion_sizes z ON z.organization_id = p.organization_id AND z.key = v.column8 AND z.active = 1`,
  );
  batched(
    items,
    (values) => `INSERT INTO meal_size_items (id, created_at, updated_at, organization_id, meal_size_id, name, label, category, plan_id, tu_amount, sort_order, meal_time_id)
      SELECT v.column1, v.column2, v.column3, v.column4, m.id, v.column6, v.column6, v.column7, m.plan_id, v.column8, v.column9, t.id
      FROM (VALUES ${values}) v JOIN meal_sizes m ON m.organization_id = v.column4 AND m.key = v.column5
      JOIN meal_times t ON t.organization_id = v.column4 AND t.key = v.column7`,
  );

  return {
    statements: out,
    counts: {
      plans: planNames.length,
      ingredients: ing.length,
      dishes: dishes.length,
      recipeLines: lines.length,
      dishPlans: planDishes.length,
      mealSizes: sizes.length,
      mealSizeItems: items.length,
    },
  };
}
