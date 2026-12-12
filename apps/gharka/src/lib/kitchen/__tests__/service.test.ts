import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, clearCatalogueStmts, importCatalogue, orgStmt, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { createMealTimeService } from "../../meal-times/service";
import { type PickItem, pickPrice } from "../../orders/meal-pick";
import { categoryOptions, createKitchenService } from "../service";

const owner = actorOf("usr_o", "Olive", "owner");
const svc = (org = TEST_ORG) => createKitchenService(getDb(env), org);
const run = (query: string) => env.DB.prepare(query).run();
const first = <T>(query: string) => env.DB.prepare(query).first<T>();
const ingredientId = async (key: string) => (await first<{ id: string }>(`select id from ingredients where key = '${key}'`))!.id;
const breakfast = async () => (await svc().day(1, "M")).find((s) => s.code === "BF")!.dishes;

const paneer = {
  name: "Paneer, fresh",
  group: "dairy" as const,
  veg: true,
  per100g: { kcal: 265.5, protein: 18.3, carbs: 1.2, fat: 20.8, fibre: 0 },
  buyAedPerKg: 28.5,
  yieldPct: 95,
  menuWording: "paneer",
};

beforeAll(applyMigrations);
beforeEach(async () => {
  await env.DB.batch([
    ...clearCatalogueStmts(),
    env.DB.prepare("delete from users"),
    env.DB.prepare("insert into users (id, name, email, status, created_at, updated_at) values ('usr_o', 'Olive', 'o@x.io', 'active', 1, 1)"),
    orgStmt(),
  ]);
  await importCatalogue(TEST_ORG);
});

test("a dish's plans come from dish_plans and its meal from category, not the old columns", async () => {
  await run("update dishes set offered_to = '[]', slot = ''");
  expect((await breakfast()).map((d) => Object.keys(d.byPlan))).toEqual([["balanced", "vegetarian"]]);
  await run("delete from dish_plans where plan_id = (select id from plans where key = 'vegetarian')");
  expect((await breakfast()).map((d) => Object.keys(d.byPlan))).toEqual([["balanced"]]);
  expect(await svc().dish("D01-BF-V1", "M")).toMatchObject({ slot: "BF", category: "breakfast", planKeys: ["balanced"], active: true });
});

test("a switched-off dish leaves the day but can still be opened", async () => {
  await run("update dishes set active = 0 where code = 'D01-BF-V1'");
  expect(await breakfast()).toEqual([]);
  expect(await svc().dish("D01-BF-V1", "M")).toMatchObject({ active: false });
});

test("Small and Large grams follow that tier's full-day meal size", async () => {
  const at = async (tier: "S" | "L") => (await svc().dish("D01-BF-V1", tier))!;
  const line = (d: Awaited<ReturnType<typeof at>>) => d.lines.find((l) => l.planKey === "balanced")!;
  expect(line(await at("S")).gramsS).toBeCloseTo(55.25, 0); // 65 g x 1.7 GU x 0.5
  expect((await at("S")).byPlan.balanced.kcal).toBeCloseTo(0.85 * 91);
  await run("update meal_size_items set tu_amount = 300 where category = 'breakfast' and meal_size_id in (select id from meal_sizes where key = 'balanced-large-full')");
  expect(line(await at("L"))).toMatchObject({ gramsM: 65, gramsL: 97.5 });
  expect((await at("L")).byPlan.balanced.kcal).toBeCloseTo(1.5 * 91);
});

test("a plan carries its full-day price per tier, in its own kitchen only", async () => {
  const balanced = (await svc().plans()).find((p) => p.key === "balanced")!;
  expect(balanced.priceAed).toEqual({ S: 80, M: 90, L: 100 });
  expect(await svc("org_other").plans()).toEqual([]);
});

test("a plan's price is what all the meals of its full-day size cost, or its own column without one", async () => {
  await run("update meal_times set price_multiplier = 120 where key = 'lunch'");
  const sizeId = (await first<{ id: string }>("select id from meal_sizes where key = 'balanced-medium-full'"))!.id;
  const { base_price } = (await first<{ base_price: number }>(`select base_price from meal_sizes where id = '${sizeId}'`))!;
  const items = (await env.DB.prepare(`select t.key as time, i.tu_amount as tuAmount, t.price_multiplier as multiplier
    from meal_size_items i join meal_times t on t.id = i.meal_time_id where i.meal_size_id = '${sizeId}'`).all<PickItem>()).results;
  const fixed = await createMealTimeService(getDb(env), TEST_ORG).fixedFils();
  const all = pickPrice(base_price, fixed, items, items.map((i) => i.time)) / 100;
  const medium = async () => (await svc().plans()).find((p) => p.key === "balanced")!.priceAed.M;
  expect(await medium()).toBe(all);
  expect(all).toBeGreaterThan((await first<{ price_m: number }>("select price_m from plans where key = 'balanced'"))!.price_m / 100);
  await run(`update meal_sizes set active = 0 where id = '${sizeId}'`);
  expect(await medium()).toBe(90);
});

test("a new ingredient takes a key from its name, numbered when taken, and is audited", async () => {
  const one = await svc().createIngredient(paneer, owner);
  const two = await svc().createIngredient(paneer, owner);
  expect([one.ok, two.ok]).toEqual([true, true]);
  const rows = (await env.DB.prepare("select key, kcal, protein, buy_per_kg, yield from ingredients where name = 'Paneer, fresh' order by key").all()).results;
  expect(rows).toEqual([
    { key: "paneer_fresh", kcal: 2655, protein: 183, buy_per_kg: 2850, yield: 950 },
    { key: "paneer_fresh_2", kcal: 2655, protein: 183, buy_per_kg: 2850, yield: 950 },
  ]);
  expect(await first("select count(*) as n from audit_log where action = 'ingredient.create'")).toEqual({ n: 2 });
});

test("two creates of one name at once both succeed, the second numbered", async () => {
  const made = await Promise.all([svc().createIngredient(paneer, owner), svc().createIngredient(paneer, owner)]);
  expect(made.map((r) => r.ok)).toEqual([true, true]);
  const rows = (await env.DB.prepare("select key from ingredients where name = 'Paneer, fresh' order by key").all()).results;
  expect(rows).toEqual([{ key: "paneer_fresh" }, { key: "paneer_fresh_2" }]);
  expect(await first("select count(*) as n from audit_log where action = 'ingredient.create'")).toEqual({ n: 2 });
});

test("a full edit rewrites the ingredient and is audited, in its own kitchen only", async () => {
  const id = await ingredientId("idli");
  expect(await svc("org_other").editIngredient({ ...paneer, id }, owner)).toEqual({ ok: false, code: "not_found" });
  expect(await first("select count(*) as n from audit_log")).toEqual({ n: 0 });
  expect(await svc().editIngredient({ ...paneer, id }, owner)).toEqual({ ok: true });
  expect(await first(`select name, "group", fat, key from ingredients where id = '${id}'`)).toEqual({ name: "Paneer, fresh", group: "dairy", fat: 208, key: "idli" });
  expect(await first("select count(*) as n from audit_log where action = 'ingredient.update'")).toEqual({ n: 1 });
});

test("a vegetarian ingredient cannot turn non-vegetarian while a vegetarian dish uses it", async () => {
  const idli = await ingredientId("idli");
  expect(await svc().editIngredient({ ...paneer, id: idli, veg: false }, owner)).toEqual({ ok: false, code: "veg_dish" });
  expect(await first(`select veg from ingredients where id = '${idli}'`)).toEqual({ veg: 1 });
  const created = await svc().createIngredient(paneer, owner);
  const unused = created.ok ? created.id : "";
  expect(await svc().editIngredient({ ...paneer, id: unused, veg: false }, owner)).toEqual({ ok: true });
});

test("a renamed category shows its new label on the day and in the pickers, and keeps its slot code", async () => {
  await run("update dish_categories set label = 'Nashta' where key = 'breakfast'");
  expect((await svc().day(1, "M")).find((s) => s.code === "BF")).toMatchObject({ key: "breakfast", label: "Nashta" });
  expect((await categoryOptions(getDb(env), TEST_ORG)).find((c) => c.key === "breakfast")).toEqual({ key: "breakfast", code: "BF", label: "Nashta", active: true });
});

test("a kitchen with no category rows still offers the five meals", async () => {
  expect((await categoryOptions(getDb(env), "org_other")).map((c) => c.label)).toEqual(["Breakfast", "Mid-morning", "Lunch", "Evening snack", "Dinner"]);
});
