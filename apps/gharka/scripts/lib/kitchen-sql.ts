// Pure: turns the owner's workbook (sheet name -> rows of cells) into D1 statements.
// Re-running is safe: plans, ingredients and dishes upsert on their keys (ids are kept, so
// later orders can reference them) and recipe lines are replaced.
import { nanoid } from "nanoid";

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

const SETTINGS: Record<string, string> = {
  "Tier factor – S": "tierS",
  "Tier factor – M": "tierM",
  "Tier factor – L": "tierL",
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
  for (const r of dishes) {
    const code = String(r[0]).trim();
    const slot = code.split("-")[1] ?? "";
    const to = offered.get(`${num(r[1])}|${String(r[2]).trim()}|${String(r[3]).trim()}`);
    if (!to) throw new Error(`dish ${code} is not in the 14-Day Calendar`);
    // The owner's rule: a vegetarian plan is never served a non-veg dish.
    if (!isVeg(r[5]) && to.includes("vegetarian")) throw new Error(`non-veg dish ${code} is offered to the Vegetarian plan`);
    out.push(`INSERT INTO dishes (id, created_at, updated_at, organization_id, code, cycle_day, slot, option, name, veg, region, description, offered_to)
      VALUES (${id("dsh")}, ${stamp}, ${org}, ${quote(code)}, ${num(r[1])}, ${quote(slot)}, ${str(r[3])}, ${str(r[4])}, ${isVeg(r[5]) ? 1 : 0}, ${str(r[6])}, ${str(r[7])}, ${quote(JSON.stringify(to))})
      ON CONFLICT(organization_id, code) DO UPDATE SET cycle_day = excluded.cycle_day, slot = excluded.slot, option = excluded.option, name = excluded.name,
        veg = excluded.veg, region = excluded.region, description = excluded.description, offered_to = excluded.offered_to, updated_at = excluded.updated_at`);
  }

  // Recipe lines: replaced wholesale, in batches (D1 caps a statement at 100 KB).
  const lines = table(sheets, "Recipe Lines", "Dish ID").rows;
  out.push(`DELETE FROM recipe_lines WHERE organization_id = ${org}`);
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

  return { statements: out, counts: { plans: planNames.length, ingredients: ing.length, dishes: dishes.length, recipeLines: lines.length } };
}
