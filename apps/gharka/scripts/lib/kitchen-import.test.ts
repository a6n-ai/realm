// Runs the generated SQL against the migrated D1, so column names, keys and links are the real ones.
import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { ensureTestOrg } from "../../test/helpers";
import { applyMigrations } from "../../test/migrate";
import { sheets } from "./kitchen-fixture";
import { CATALOGUE_TABLES, kitchenSql } from "./kitchen-sql";

const load = async (org: string, now: number) => {
  const { statements } = kitchenSql(sheets, org, now);
  await env.DB.batch(statements.map((s) => env.DB.prepare(s)));
};
const rows = async <T>(query: string) => (await env.DB.prepare(query).all<T>()).results;
const count = async (table: string) => (await rows<{ n: number }>(`SELECT count(*) AS n FROM ${table}`))[0].n;
const loaded = async () =>
  Object.fromEntries(await Promise.all([...CATALOGUE_TABLES, "plans", "ingredients", "duration_packages"].map(async (t) => [t, await count(t)])));

const EXPECTED = {
  food_categories: 1,
  dish_categories: 5,
  category_plans: 10,
  dishes: 2,
  dish_plans: 3,
  recipe_lines: 3,
  meal_sizes: 6,
  meal_size_items: 30,
  plans: 2,
  ingredients: 2,
  meal_times: 5,
  duration_packages: 3,
};
const planIds = () => rows<{ key: string; id: string }>("SELECT key, id FROM plans ORDER BY key");
const unlinked = async () => ({
  mealSizes: await count("meal_sizes m WHERE NOT EXISTS (SELECT 1 FROM plans p WHERE p.id = m.plan_id AND m.key LIKE p.key || '-%')"),
  items: await count("meal_size_items i JOIN meal_sizes m ON m.id = i.meal_size_id WHERE i.plan_id <> m.plan_id"),
  dishPlans: await count("dish_plans d WHERE NOT EXISTS (SELECT 1 FROM plans p WHERE p.id = d.plan_id)"),
  mealTimes: await count("meal_size_items i WHERE NOT EXISTS (SELECT 1 FROM meal_times t WHERE t.id = i.meal_time_id AND t.key = i.category)"),
});

describe("kitchen import", () => {
  let org: string;
  beforeAll(async () => {
    await applyMigrations();
    org = await ensureTestOrg();
    await load(org, 1000);
  });

  it("loads every catalogue table, linked to the plans", async () => {
    expect(await loaded()).toEqual(EXPECTED);
    expect(await unlinked()).toEqual({ mealSizes: 0, items: 0, dishPlans: 0, mealTimes: 0 });
  });

  it("settings no longer carry tier factors", () => {
    const settings = kitchenSql(sheets, org, 1).statements.find((s) => s.startsWith("INSERT INTO kitchen_settings"));
    expect(settings).toContain("packagingPerDay");
    expect(settings).not.toMatch(/tier[SML]/);
  });

  it("makes one size per plan and portion, at the workbook price", async () => {
    const prices = await rows<{ key: string; name: string; composition_key: string; base_price: number }>(
      "SELECT key, name, composition_key, base_price FROM meal_sizes WHERE key LIKE 'balanced-medium-%'",
    );
    expect(prices).toEqual([{ key: "balanced-medium-full", name: "Balanced Medium", composition_key: "full", base_price: 9000 }]);
  });

  it("sizes each item by tier, in hundredths of a GU", async () => {
    const amounts = await rows<{ key: string; category: string; tu_amount: number }>(
      `SELECT m.key, i.category, i.tu_amount FROM meal_size_items i JOIN meal_sizes m ON m.id = i.meal_size_id
       WHERE m.composition_key = 'full' AND m.key LIKE 'balanced-%' AND i.category IN ('lunch', 'mid_morning')`,
    );
    expect(Object.fromEntries(amounts.map((a) => [`${a.key.split("-")[1]} ${a.category}`, a.tu_amount]))).toEqual({
      "small lunch": 170,
      "medium lunch": 200,
      "large lunch": 230,
      "small mid_morning": 85,
      "medium mid_morning": 100,
      "large mid_morning": 115,
    });
  });

  it("takes calories from the plan's dishes, one serving at medium", async () => {
    const [range] = await rows<{ kcal_min: number; kcal_max: number }>(
      "SELECT kcal_min, kcal_max FROM meal_sizes WHERE key = 'balanced-medium-full'",
    );
    // 65 g idli at 140 kcal plus 100 g chicken at 165 kcal.
    expect(range).toEqual({ kcal_min: 256, kcal_max: 256 });
  });

  it("imports again after the clear list, keeping plan ids", async () => {
    const before = await planIds();
    for (const table of CATALOGUE_TABLES) await env.DB.prepare(`DELETE FROM ${table}`).run();
    await load(org, 2000);
    expect(await planIds()).toEqual(before);
    expect(await loaded()).toEqual(EXPECTED);
    expect(await unlinked()).toEqual({ mealSizes: 0, items: 0, dishPlans: 0, mealTimes: 0 });
  });

  it("reimport replaces every period with the three seeds", async () => {
    await env.DB.prepare(`INSERT INTO duration_packages (id, created_at, updated_at, organization_id, days, label)
      VALUES ('dur_old', 1, 1, ?, 26, '1 month')`).bind(org).run();
    await env.DB.prepare("UPDATE duration_packages SET max_count = 2, updated_at = 9999 WHERE label = 'Weekly'").run();
    for (const table of CATALOGUE_TABLES) await env.DB.prepare(`DELETE FROM ${table}`).run();
    await load(org, 3000);
    const periods = await rows<{ label: string; days: number; unit: string; day_sets: string; max_count: number; sort_order: number }>(
      "SELECT label, days, unit, day_sets, max_count, sort_order FROM duration_packages ORDER BY sort_order",
    );
    const monFri = ["mon", "tue", "wed", "thu", "fri"];
    const three = [monFri, [...monFri, "sat"], [...monFri, "sat", "sun"]];
    expect(periods.map((p) => ({ ...p, day_sets: JSON.parse(p.day_sets) }))).toEqual([
      { label: "Trial", days: 3, unit: "days", day_sets: [[...monFri, "sat"]], max_count: 1, sort_order: 0 },
      { label: "Weekly", days: 1, unit: "weeks", day_sets: three, max_count: 4, sort_order: 1 },
      { label: "Monthly", days: 4, unit: "weeks", day_sets: three, max_count: 6, sort_order: 2 },
    ]);
  });
});
