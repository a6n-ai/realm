import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, clearCatalogueStmts, importCatalogue, stockDishes, insertOrg, orgStmt, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { calorieRange } from "../../kitchen/nutrition";
import { createKitchenService, pickableIngredients } from "../../kitchen/service";
import { createOrderService } from "../../orders/service";
import { createCatalogService } from "../service";

const owner = actorOf("usr_o", "Olive", "owner");
const svc = (org = TEST_ORG, newCode?: () => string) => createCatalogService(getDb(env), org, newCode);
const kitchen = () => createKitchenService(getDb(env), TEST_ORG);
const first = <T>(query: string) => env.DB.prepare(query).first<T>();
const all = async (query: string) => (await env.DB.prepare(query).all()).results;
const idOf = async (table: string, where: string) => (await first<{ id: string }>(`select id from ${table} where ${where}`))!.id;
const idliDish = () => idOf("dishes", "code = 'D01-BF-V1'");
const chickenDish = () => idOf("dishes", "code = 'D01-LN-N1'");
const idli = () => idOf("ingredients", "key = 'idli'");
const chicken = () => idOf("ingredients", "key = 'chicken'");
const sizeNamed = async (key: string) => {
  const id = await idOf("meal_sizes", `key = '${key}'`);
  return (await svc().mealSizes()).find((s) => s.id === id)!;
};
const lines = (size: { items: { category: string; mealTimeId: string; gu: number }[] }) => size.items.map(({ category, mealTimeId, gu }) => ({ category, mealTimeId, gu }));
const audits = (action: string) => first<{ n: number }>(`select count(*) as n from audit_log where action = '${action}'`).then((r) => r!.n);
const links = (code: string) =>
  all(`select p.key from dish_plans l join plans p on p.id = l.plan_id join dishes d on d.id = l.dish_id where d.code = '${code}' order by p.sort_order`).then((r) => r.map((x) => x.key));
const offered = async (code: string) => JSON.parse((await first<{ offered_to: string }>(`select offered_to from dishes where code = '${code}'`))!.offered_to) as string[];
const recipe = (code: string, plan: string) =>
  all(`select r.grams_s, r.grams_m, r.grams_l, r.role from recipe_lines r join dishes d on d.id = r.dish_id where d.code = '${code}' and r.plan_key = '${plan}' order by r.sort_order`);
const dish = { name: "Dal Khichdi", category: "lunch", veg: true, region: "Gujarati", description: undefined, image: undefined };

beforeAll(applyMigrations);
beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare("delete from orders"),
    env.DB.prepare("delete from customers"),
    ...clearCatalogueStmts(),
    env.DB.prepare("delete from portion_sizes"),
    env.DB.prepare("delete from users"),
    env.DB.prepare("insert into users (id, name, email, status, created_at, updated_at) values ('usr_o', 'Olive', 'o@x.io', 'active', 1, 1)"),
    orgStmt(),
  ]);
  await importCatalogue(TEST_ORG);
});

test("meal sizes list their price, GU and a calorie range that follows the active dishes", async () => {
  expect((await svc().mealSizes()).length).toBe(6);
  const size = await sizeNamed("balanced-medium-full");
  expect(size).toMatchObject({ planKey: "balanced", tier: "medium", sizeName: "Medium", meals: "full", priceAed: 90, active: true, kcalMin: 256, kcalMax: 256 });
  expect(size.items.map((i) => [i.category, i.gu])).toEqual([["breakfast", 2], ["mid_morning", 1], ["lunch", 2], ["evening_snack", 1], ["dinner", 2]]);
  await env.DB.prepare("update dishes set active = 0 where code = 'D01-LN-N1'").run();
  expect(await sizeNamed("balanced-medium-full")).toMatchObject({ kcalMin: 91, kcalMax: 91 });
  expect(await svc("org_other").mealSizes()).toEqual([]);
});

test("a meal size row says how many servings a day", async () => {
  const size = await sizeNamed("balanced-medium-full");
  // 2 + 1 + 2 + 1 + 2 GU, each at its category's servings per GU
  const perGu = new Map((await svc().mealSizeOptions()).categories.map((c) => [c.key, c.servingsPerGu]));
  expect(size.servings).toBeCloseTo(size.items.reduce((t, i) => t + i.gu * perGu.get(i.category)!, 0), 2);
  expect(size.items.every((i) => Math.abs(i.servings - i.gu * perGu.get(i.category)!) < 0.01)).toBe(true);
  expect(size).not.toHaveProperty("targetKcal");
});

test("the editor gets the lightest and heaviest dish of one serving, by category and plan, and leaves out a category with no recipe", async () => {
  const lunch = (await svc().mealSizeOptions()).categories.find((c) => c.key === "lunch")!;
  const row = await sizeNamed("balanced-medium-full");
  const item = row.items.find((i) => i.category === "lunch")!;
  expect(lunch.kcal.balanced).toBeDefined();
  expect(calorieRange([{ servings: item.servings, kcal: lunch.kcal.balanced }])).toEqual(item.kcal);
  await env.DB.prepare("delete from recipe_lines where plan_key = 'balanced' and dish_id in (select id from dishes where category = 'lunch')").run();
  const after = (await svc().mealSizeOptions()).categories.find((c) => c.key === "lunch")!;
  expect(after.kcal.balanced).toBeUndefined();
});

test("a dish with no recipe does not pull the lightest dish down to zero", async () => {
  const before = (await svc().mealSizeOptions()).categories.find((c) => c.key === "lunch")!.kcal.balanced!;
  const dishId = await chickenDish();
  await env.DB.prepare("delete from recipe_lines where dish_id = ? and plan_key = 'balanced'").bind(dishId).run();
  const after = (await svc().mealSizeOptions()).categories.find((c) => c.key === "lunch")?.kcal.balanced;
  expect(before[0]).toBeGreaterThan(0);
  expect(after === undefined || after[0] > 0).toBe(true);
});

test("a full-day price save writes the meal size", async () => {
  const size = await sizeNamed("balanced-large-full");
  const res = await svc().updateMealSize({ id: size.id, priceAed: 111.5, active: false, items: [{ ...lines(size)[0], gu: 2.5 }, ...lines(size).slice(1)] }, owner);
  expect(res).toEqual({ ok: true });
  expect(await sizeNamed("balanced-large-full")).toMatchObject({ priceAed: 111.5, active: false });
  expect((await sizeNamed("balanced-large-full")).items[0].gu).toBe(2.5);
  expect(await audits("meal_size.update")).toBe(1);
});

test("a meal size save replaces its items and components", async () => {
  const size = await sizeNamed("balanced-medium-full");
  const [lunch, dinner] = ["lunch", "dinner"].map((key) => lines(size).find((i) => i.category === key)!);
  const save = { id: size.id, priceAed: 90, active: true };
  expect(await svc().updateMealSize({ ...save, items: [lunch, lunch] }, owner)).toEqual({ ok: false, code: "invalid" });
  expect(await svc().updateMealSize({ ...save, active: false, items: [lunch, { ...dinner, mealTimeId: lunch.mealTimeId }] }, owner)).toEqual({ ok: true });
  expect(await svc().updateMealSize({ ...save, items: [lunch, dinner] }, owner)).toEqual({ ok: true });
  expect((await sizeNamed("balanced-medium-full")).items.map((i) => [i.category, i.time])).toEqual([["lunch", "lunch"], ["dinner", "dinner"]]);
  expect(await first(`select components from meal_sizes where id = '${size.id}'`)).toEqual({ components: '["lunch","dinner"]' });
  expect(await all(`select name, label, sort_order from meal_size_items where meal_size_id = '${size.id}' order by sort_order`)).toEqual([
    { name: "Lunch", label: "Lunch", sort_order: 0 },
    { name: "Dinner", label: "Dinner", sort_order: 1 },
  ]);
});

test("a size on sale must be able to meet the saved meal-pick minimums", async () => {
  await env.DB.prepare("update kitchen_settings set data = json_patch(data, ?) where organization_id = ?").bind(JSON.stringify({ minMeals: 3, minMain: 2 }), TEST_ORG).run();
  const size = await sizeNamed("balanced-medium-full");
  const [breakfast, lunch, dinner] = ["breakfast", "lunch", "dinner"].map((key) => lines(size).find((i) => i.category === key)!);
  const save = { id: size.id, priceAed: 90, active: true };
  const refused = { ok: false, code: "no_pick", message: "A size on sale needs at least 3 meals, with at least 2 main meals (lunch and dinner)" };
  expect(await svc().updateMealSize({ ...save, items: [lunch, dinner] }, owner)).toEqual(refused);
  expect(await svc().updateMealSize({ ...save, items: [breakfast, lunch] }, owner)).toEqual(refused);
  expect(await svc().updateMealSize({ ...save, items: [breakfast, lunch, dinner] }, owner)).toEqual({ ok: true });
});

test("a size on sale needs a valid meal pick, while a retired one saves as it is", async () => {
  const size = await sizeNamed("balanced-medium-full");
  const [breakfast, midMorning, lunch, dinner] = ["breakfast", "mid_morning", "lunch", "dinner"].map((key) => lines(size).find((i) => i.category === key)!);
  const save = { id: size.id, priceAed: 90, active: true };
  const refused = { ok: false, code: "no_pick", message: "A size on sale needs at least 2 meals, with at least 1 main meal (lunch or dinner)" };
  // One meal time, then two with no main one.
  expect(await svc().updateMealSize({ ...save, items: [lunch] }, owner)).toEqual(refused);
  expect(await svc().updateMealSize({ ...save, items: [breakfast, midMorning] }, owner)).toEqual(refused);
  // A switched-off meal time does not count.
  await env.DB.prepare("update meal_times set active = 0 where key = 'dinner'").run();
  expect(await svc().updateMealSize({ ...save, items: [lunch, dinner] }, owner)).toEqual({ ...refused, message: "A size on sale needs at least 2 meals, with at least 1 main meal (lunch)" });
  expect(await audits("meal_size.update")).toBe(0);
  expect((await sizeNamed("balanced-medium-full")).items.length).toBe(5);
  expect(await svc().updateMealSize({ ...save, active: false, items: [lunch] }, owner)).toEqual({ ok: true });
});

test("a restore refuses a meal size with no valid meal pick and leaves it retired", async () => {
  const size = await sizeNamed("balanced-medium-full");
  const lunch = lines(size).find((i) => i.category === "lunch")!;
  const restore = { kind: "meal_size" as const, id: size.id, active: true };
  await svc().updateMealSize({ id: size.id, priceAed: 90, active: false, items: [lunch] }, owner);
  expect(await svc().setActive(restore, owner)).toEqual({ ok: false, code: "no_pick", message: "A size on sale needs at least 2 meals, with at least 1 main meal (lunch or dinner)" });
  expect((await sizeNamed("balanced-medium-full")).active).toBe(false);
  await svc().updateMealSize({ id: size.id, priceAed: 90, active: false, items: lines(size) }, owner);
  expect(await svc().setActive(restore, owner)).toEqual({ ok: true });
  expect((await sizeNamed("balanced-medium-full")).active).toBe(true);
});

test("a meal size save refuses an unlinked category, an unknown meal time and another kitchen, writing nothing", async () => {
  const size = await sizeNamed("balanced-medium-full");
  const [item] = lines(size);
  const save = { id: size.id, priceAed: 1, active: true, items: [item] };
  for (const items of [[], [{ ...item, category: "nothing" }], [{ ...item, mealTimeId: "mtm_nothing" }]]) {
    expect(await svc().updateMealSize({ ...save, items }, owner)).toEqual({ ok: false, code: "invalid" });
  }
  await env.DB.prepare("delete from category_plans where category_id = (select id from dish_categories where key = ?)").bind(item.category).run();
  expect(await svc().updateMealSize(save, owner)).toEqual({ ok: false, code: "invalid" });
  expect(await svc(await insertOrg()).updateMealSize(save, owner)).toEqual({ ok: false, code: "not_found" });
  expect((await sizeNamed("balanced-medium-full")).priceAed).toBe(90);
  expect((await sizeNamed("balanced-medium-full")).items.length).toBe(5);
  expect(await audits("meal_size.update")).toBe(0);
});

test("the full-day price is the base price while every meal time is on", async () => {
  expect((await sizeNamed("balanced-medium-full")).fullDayAed).toBe(90);
});

test("the full-day price is the one an order of every active meal time pays", async () => {
  await stockDishes(TEST_ORG);
  await env.DB.prepare("update meal_times set active = 0 where key = 'evening_snack'").run();
  const size = await sizeNamed("balanced-medium-full");
  const sold = (await createOrderService(getDb(env), TEST_ORG).mealSizes()).find((m) => m.id === size.id)!;
  expect(size.fullDayAed).toBe(sold.priceAed);
  expect(size.fullDayAed).not.toBe(size.priceAed);
});

test("the meal size editor gets each category's plans and the meal times", async () => {
  const { categories, mealTimes } = await svc().mealSizeOptions();
  expect(categories.find((c) => c.key === "lunch")).toEqual({ key: "lunch", label: "Lunch", servingsPerGu: expect.any(Number), planKeys: ["balanced", "vegetarian"], mealTimeIds: [], kcal: expect.any(Object) });
  expect(mealTimes[0]).toEqual({ id: expect.any(String), key: "breakfast", label: "Breakfast" });
  expect(mealTimes).toHaveLength(5);
});

const planIdOf = (key: string) => idOf("plans", `key = '${key}'`);
const detailsOf = async (key: string) => {
  const size = await sizeNamed(key);
  const plan = await planIdOf(size.planKey);
  return { id: size.id, name: size.name, description: size.description ?? undefined, planId: plan, tier: size.tier, priceAed: size.priceAed, active: size.active, items: lines(size) };
};

test("a meal size takes a new name and description and keeps its key", async () => {
  const save = await detailsOf("balanced-medium-full");
  expect(await svc().updateMealSize({ ...save, name: "Everyday plate", description: "Two rotis and dal" }, owner)).toEqual({ ok: true });
  expect(await sizeNamed("balanced-medium-full")).toMatchObject({ key: "balanced-medium-full", name: "Everyday plate", description: "Two rotis and dal" });
  expect((await svc().mealSizeOptions()).plans.map((p) => p.name)).toContain("Balanced");
});

test("a meal size moves to a plan whose portion is free, items with it", async () => {
  const target = await sizeNamed("vegetarian-large-full");
  await svc().setActive({ kind: "meal_size", id: target.id, active: false }, owner);
  const save = await detailsOf("balanced-large-full");
  const vegetarian = await planIdOf("vegetarian");
  expect(await svc().updateMealSize({ ...save, planId: vegetarian, priceAed: 95 }, owner)).toEqual({ ok: true });
  expect(await sizeNamed("balanced-large-full")).toMatchObject({ planKey: "vegetarian", tier: "large" });
  expect(await first(`select count(*) as n from meal_size_items where meal_size_id = '${save.id}' and plan_id = '${vegetarian}'`)).toEqual({ n: save.items.length });
});

test("one plan and portion holds one size on sale: a move, a new size and a restore are refused", async () => {
  const taken = { ok: false, code: "slot_taken" };
  const medium = await detailsOf("balanced-medium-full");
  expect(await svc().updateMealSize({ ...medium, tier: "large" }, owner)).toEqual(taken);
  expect((await sizeNamed("balanced-medium-full")).tier).toBe("medium");
  const { id, ...fresh } = medium;
  expect(await svc().createMealSize(fresh, owner)).toEqual(taken);
  await svc().setActive({ kind: "meal_size", id, active: false }, owner);
  expect(await svc().createMealSize({ ...fresh, name: "Balanced Medium Plus" }, owner)).toEqual({ ok: true });
  expect(await svc().setActive({ kind: "meal_size", id, active: true }, owner)).toEqual(taken);
  const made = (await svc().mealSizes()).find((s) => s.name === "Balanced Medium Plus")!;
  expect(made).toMatchObject({ planKey: "balanced", tier: "medium", meals: "full", priceAed: fresh.priceAed, active: true });
  expect(made.items).toHaveLength(fresh.items.length);
  expect((await createOrderService(getDb(env), TEST_ORG).mealSizes()).map((s) => s.id)).toContain(made.id);
  expect(await audits("meal_size.create")).toBe(1);
});

test("a meal size with orders keeps its plan and portion, and still takes a new name", async () => {
  const save = await detailsOf("balanced-large-full");
  await svc().setActive({ kind: "meal_size", id: (await sizeNamed("vegetarian-large-full")).id, active: false }, owner);
  await env.DB.batch([
    env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name) values ('cus_1', 0, 0, ?, 'C')").bind(TEST_ORG),
    env.DB.prepare(`insert into orders (id, created_at, updated_at, organization_id, customer_id, plan_key, tier, days, start_date, price_per_day, total, meal_size_id)
      values ('ord_1', 0, 0, ?, 'cus_1', 'balanced', 'large', 6, '2026-12-14', 1, 6, ?)`).bind(TEST_ORG, save.id),
  ]);
  expect(await svc().updateMealSize({ ...save, planId: await planIdOf("vegetarian") }, owner)).toEqual({ ok: false, code: "has_orders" });
  expect(await svc().updateMealSize({ ...save, name: "Big plate" }, owner)).toEqual({ ok: true });
});

const untick = (size: string) => env.DB.prepare("delete from plan_sizes where size_key = ? and plan_id = (select id from plans where key = 'balanced')").bind(size).run();
const sizeCount = () => first<{ n: number }>("select count(*) as n from meal_sizes");

test("the server rejects a meal size for a size the plan does not offer", async () => {
  const refused = { ok: false, code: "size_not_offered" };
  const medium = await detailsOf("balanced-medium-full");
  const { id, ...fresh } = medium;
  await untick("large");
  expect(await svc().createMealSize({ ...fresh, tier: "large" }, owner)).toEqual(refused);
  expect(await sizeCount()).toEqual({ n: 6 });
  expect(await svc().updateMealSize({ ...medium, tier: "large" }, owner)).toEqual(refused);
  expect((await sizeNamed("balanced-medium-full")).tier).toBe("medium");
  // A switched-off size takes a retired meal size only, and leaves the editor's options.
  await env.DB.prepare("update portion_sizes set active = 0 where key = 'small'").run();
  expect(await svc().createMealSize({ ...fresh, tier: "small" }, owner)).toEqual(refused);
  expect(await svc().createMealSize({ ...fresh, tier: "small", active: false }, owner)).toEqual({ ok: true });
  expect((await svc().mealSizeOptions()).plans.find((p) => p.id === fresh.planId)!.sizes).toEqual([{ key: "medium", name: "Medium", scale: 1 }]);
});

test("a restore is refused when the plan no longer offers the size", async () => {
  const { id } = await sizeNamed("balanced-small-full");
  await svc().setActive({ kind: "meal_size", id, active: false }, owner);
  await untick("small");
  expect(await svc().setActive({ kind: "meal_size", id, active: true }, owner)).toEqual({ ok: false, code: "size_not_offered" });
  expect((await sizeNamed("balanced-small-full")).active).toBe(false);
});

test("a new dish is outside the cycle, with an APP code and no plans", async () => {
  const res = await svc().createDish(dish, owner);
  expect(res.ok).toBe(true);
  const code = res.ok ? res.code : "";
  expect(code).toMatch(/^APP-[A-Z0-9]{6}$/);
  expect(await first(`select cycle_day, slot, category, option, veg, offered_to, active from dishes where code = '${code}'`)).toEqual({
    cycle_day: 0,
    slot: "",
    category: "lunch",
    option: "",
    veg: 1,
    offered_to: "[]",
    active: 1,
  });
  expect((await svc().dishes()).find((d) => d.code === code)).toMatchObject({ planKeys: [], cycleDay: 0 });
  expect(await audits("dish.create")).toBe(1);
  expect(await svc().createDish({ ...dish, category: "brunch" }, owner)).toEqual({ ok: false, code: "invalid" });
});

test("each dish says its calories and ingredient count for one Medium serving, per plan with a recipe", async () => {
  const lineRows = await all("select r.plan_key, r.grams_m, i.kcal from recipe_lines r join ingredients i on i.id = r.ingredient_id join dishes d on d.id = r.dish_id where d.code = 'D01-BF-V1' and r.grams_m > 0");
  const plans = [...new Set(lineRows.map((r) => r.plan_key as string))];
  expect(plans.length).toBeGreaterThan(0);
  const row = (await svc().dishes()).find((d) => d.code === "D01-BF-V1")!;
  expect(Object.keys(row.recipes).sort()).toEqual(plans.sort());
  for (const plan of plans) {
    const own = lineRows.filter((r) => r.plan_key === plan);
    const kcal = Math.round(own.reduce((t, r) => t + (r.grams_m as number) * (r.kcal as number), 0) / 10000);
    expect(row.recipes[plan]).toEqual({ kcal, lines: own.length });
    expect(kcal).toBeGreaterThan(0);
  }
  expect(row.recipes).not.toHaveProperty("grams");
});

test("a plan with no recipe lines for the dish, or only empty ones, is left out of its calories", async () => {
  const id = await idliDish();
  await env.DB.prepare("update recipe_lines set grams_m = 0 where dish_id = ? and plan_key = 'balanced'").bind(id).run();
  expect((await svc().dishes()).find((d) => d.id === id)!.recipes).not.toHaveProperty("balanced");
  await env.DB.prepare("delete from recipe_lines where dish_id = ?").bind(id).run();
  expect((await svc().dishes()).find((d) => d.id === id)!.recipes).toEqual({});
});

test("a dish says its calorie range over its offered plans, and which of them lack a recipe or have a short one", async () => {
  const id = await idliDish();
  const row = async () => (await svc().dishes()).find((d) => d.id === id)!;
  const before = await row();
  expect(before.planKeys.length).toBeGreaterThan(1);
  const kcals = before.planKeys.map((k) => before.recipes[k]?.kcal).filter((k) => k !== undefined);
  expect(before.kcalRange).toEqual([Math.min(...kcals), Math.max(...kcals)]);
  const [gone, thin] = before.planKeys.filter((k) => before.recipes[k]);
  await env.DB.prepare("delete from recipe_lines where dish_id = ? and plan_key = ?").bind(id, gone).run();
  const lines = (await all(`select id from recipe_lines where dish_id = '${id}' and plan_key = '${thin}' and grams_m > 0`)).map((l) => l.id as string);
  for (const line of lines.slice(2)) await env.DB.prepare("delete from recipe_lines where id = ?").bind(line).run();
  const after = await row();
  expect(after.missing).toEqual(expect.arrayContaining([gone]));
  expect(after.short).toContain(thin);
  expect(after.kcalRange).not.toBeNull();
  await env.DB.prepare("delete from recipe_lines where dish_id = ?").bind(id).run();
  expect(await row()).toMatchObject({ kcalRange: null, missing: before.planKeys, short: [] });
});

test("a dish made in the app has no recipe on any plan, and another kitchen's recipes never show", async () => {
  const res = await svc().createDish(dish, owner);
  const code = res.ok ? res.code : "";
  expect((await svc().dishes()).find((d) => d.code === code)).toMatchObject({ planKeys: [], recipes: {} });
  expect(await svc("org_other").dishes()).toEqual([]);
});

test("a taken dish code is tried again", async () => {
  const codes = ["APP-AAAAAA", "APP-AAAAAA", "APP-BBBBBB"];
  const next = () => codes.shift()!;
  await svc(TEST_ORG, next).createDish(dish, owner);
  expect(await svc(TEST_ORG, next).createDish(dish, owner)).toMatchObject({ ok: true, code: "APP-BBBBBB" });
  expect(await audits("dish.create")).toBe(2);
});

test("a dish gets a plan only once that plan has recipe lines, and offeredTo follows", async () => {
  const res = await svc().createDish(dish, owner);
  const { id, code } = res.ok ? res : { id: "", code: "" };
  expect(await svc().setDishPlans({ dishId: id, planKeys: ["balanced"] }, owner)).toEqual({ ok: false, code: "no_recipe" });
  await svc().saveRecipe({ dishId: id, planKey: "balanced", lines: [{ ingredientId: await idli(), role: "C", grams: 100 }] }, owner);
  expect(await links(code)).toEqual([]);
  expect(await svc().setDishPlans({ dishId: id, planKeys: ["balanced"] }, owner)).toEqual({ ok: true });
  expect(await links(code)).toEqual(["balanced"]);
  expect(await offered(code)).toEqual(["balanced"]);
  expect(await svc().setDishPlans({ dishId: id, planKeys: ["keto"] }, owner)).toEqual({ ok: false, code: "invalid" });
  expect(await svc().setDishPlans({ dishId: id, planKeys: [] }, owner)).toEqual({ ok: true });
  expect(await offered(code)).toEqual([]);
});

test("a recipe save replaces one plan's lines and keeps Small and Large equal to Medium", async () => {
  const ingredientId = await idli();
  const lines = [
    { ingredientId, role: "C" as const, grams: 100 },
    { ingredientId, role: "F" as const, grams: 12.5 },
  ];
  expect(await svc().saveRecipe({ dishId: await idliDish(), planKey: "balanced", lines }, owner)).toEqual({ ok: true });
  expect(await recipe("D01-BF-V1", "balanced")).toEqual([
    { grams_s: 1000, grams_m: 1000, grams_l: 1000, role: "C" },
    { grams_s: 125, grams_m: 125, grams_l: 125, role: "F" },
  ]);
  expect(await recipe("D01-BF-V1", "vegetarian")).toEqual([{ grams_s: 550, grams_m: 650, grams_l: 755, role: "C" }]);
  expect(await audits("recipe.update")).toBe(1);
});

test("saving no lines for a plan takes the dish off that plan", async () => {
  await svc().saveRecipe({ dishId: await idliDish(), planKey: "vegetarian", lines: [] }, owner);
  expect(await recipe("D01-BF-V1", "vegetarian")).toEqual([]);
  expect(await links("D01-BF-V1")).toEqual(["balanced"]);
  expect(await offered("D01-BF-V1")).toEqual(["balanced"]);
});

test("a vegetarian dish refuses meat in its recipe and keeps its lines", async () => {
  const lines = [{ ingredientId: await chicken(), role: "P" as const, grams: 50 }];
  expect(await svc().saveRecipe({ dishId: await idliDish(), planKey: "balanced", lines }, owner)).toEqual({ ok: false, code: "veg_dish" });
  expect(await recipe("D01-BF-V1", "balanced")).toEqual([{ grams_s: 550, grams_m: 650, grams_l: 755, role: "C" }]);
});

test("a recipe source returns one plan's lines with the ingredient name and Medium grams", async () => {
  const res = await svc().recipeSource({ dishId: await idliDish(), planKey: "balanced" });
  expect(res).toEqual([{ ingredientId: await idli(), name: expect.any(String), role: "C", gramsM: 65, retired: false }]);
});

test("a recipe source of another kitchen, an unknown dish or a plan with no recipe is empty", async () => {
  const dishId = await idliDish();
  expect(await svc("org_other").recipeSource({ dishId, planKey: "balanced" })).toEqual([]);
  expect(await svc().recipeSource({ dishId: "dsh_nope", planKey: "balanced" })).toEqual([]);
  await svc().saveRecipe({ dishId, planKey: "vegetarian", lines: [] }, owner);
  expect(await svc().recipeSource({ dishId, planKey: "vegetarian" })).toEqual([]);
});

test("a recipe source flags a retired ingredient", async () => {
  await svc().setActive({ kind: "ingredient", id: await idli(), active: false }, owner);
  expect(await svc().recipeSource({ dishId: await idliDish(), planKey: "balanced" })).toMatchObject([{ retired: true }]);
});

test("recipe dishes list the dishes with a recipe and the plans that have one, for this kitchen only", async () => {
  await svc().saveRecipe({ dishId: await idliDish(), planKey: "vegetarian", lines: [] }, owner);
  const dishes = await svc().recipeDishes();
  expect(dishes.length).toBeGreaterThan(1);
  expect(dishes.find((d) => d.code === "D01-BF-V1")).toMatchObject({ name: expect.any(String), planKeys: ["balanced"] });
  expect(dishes.every((d) => d.planKeys.length > 0)).toBe(true);
  expect(await svc("org_other").recipeDishes()).toEqual([]);
});

test("a recipe save refuses an unknown plan or another kitchen's ingredient", async () => {
  const other = await insertOrg();
  await env.DB.prepare(`insert into ingredients (id, created_at, updated_at, organization_id, key, name, "group", veg, kcal, protein, carbs, fat, fibre, buy_per_kg, yield)
    values ('ing_other', 1, 1, ?, 'x', 'X', 'veg', 1, 1, 1, 1, 1, 1, 1, 1000)`).bind(other).run();
  const line = { ingredientId: "ing_other", role: "C" as const, grams: 1 };
  expect(await svc().saveRecipe({ dishId: await idliDish(), planKey: "balanced", lines: [line] }, owner)).toEqual({ ok: false, code: "invalid" });
  expect(await svc().saveRecipe({ dishId: await idliDish(), planKey: "keto", lines: [] }, owner)).toEqual({ ok: false, code: "invalid" });
});

test("a vegetarian plan is never given a non-vegetarian dish", async () => {
  const id = await chickenDish();
  await svc().saveRecipe({ dishId: id, planKey: "vegetarian", lines: [{ ingredientId: await idli(), role: "C", grams: 10 }] }, owner);
  expect(await svc().setDishPlans({ dishId: id, planKeys: ["balanced", "vegetarian"] }, owner)).toEqual({ ok: false, code: "veg_plan" });
  expect(await links("D01-LN-N1")).toEqual(["balanced"]);
});

test("a dish's veg flag cannot be changed into a broken rule", async () => {
  const edit = { ...dish, active: true };
  expect(await svc().updateDish({ ...edit, id: await idliDish(), veg: false }, owner)).toEqual({ ok: false, code: "veg_plan" });
  expect(await svc().updateDish({ ...edit, id: await chickenDish(), veg: true }, owner)).toEqual({ ok: false, code: "veg_dish" });
  expect(await audits("dish.update")).toBe(0);
});

test("a dish is edited, moved to another category and switched off", async () => {
  const id = await chickenDish();
  const edit = { ...dish, id, name: "Chicken Curry", category: "dinner", veg: false, active: false, image: "https://x.io/a.webp" };
  expect(await svc().updateDish(edit, owner)).toEqual({ ok: true });
  expect(await first(`select category, active, image from dishes where id = '${id}'`)).toEqual({ category: "dinner", active: 0, image: "https://x.io/a.webp" });
  expect(await audits("dish.update")).toBe(1);
});

test("dish writes never cross kitchens", async () => {
  const other = svc(await insertOrg());
  const dishId = await idliDish();
  const missing = { ok: false, code: "not_found" };
  expect(await other.updateDish({ ...dish, id: dishId, active: false }, owner)).toEqual(missing);
  expect(await other.setDishPlans({ dishId, planKeys: [] }, owner)).toEqual(missing);
  expect(await other.saveRecipe({ dishId, planKey: "balanced", lines: [] }, owner)).toEqual(missing);
  expect(await other.dishes()).toEqual([]);
  expect(await links("D01-BF-V1")).toEqual(["balanced", "vegetarian"]);
});

const lunchCategory = () => idOf("dish_categories", "key = 'lunch'");
const balancedPlan = () => idOf("plans", "key = 'balanced'");

test("retiring a dish keeps region, description and image", async () => {
  const id = await chickenDish();
  await env.DB.prepare("update dishes set region = 'Punjabi', description = 'Slow cooked', image = 'https://x.io/a.webp' where id = ?").bind(id).run();
  expect(await svc().setActive({ kind: "dish", id, active: false }, owner)).toEqual({ ok: true });
  expect(await first(`select region, description, image, active from dishes where id = '${id}'`)).toEqual({ region: "Punjabi", description: "Slow cooked", image: "https://x.io/a.webp", active: 0 });
  expect((await svc().dishes()).find((d) => d.id === id)).toMatchObject({ active: false, region: "Punjabi", description: "Slow cooked", image: "https://x.io/a.webp" });
  expect(await audits("dish.update")).toBe(1);
});

test("a retired plan stays in the staff list, leaves the public one, and can be restored", async () => {
  const id = await balancedPlan();
  const publicKeys = async () => (await kitchen().plans()).map((p) => p.key);
  expect(await svc().setActive({ kind: "plan", id, active: false }, owner)).toEqual({ ok: true });
  expect((await svc().staffPlans()).find((p) => p.id === id)).toMatchObject({ key: "balanced", active: false });
  expect(await publicKeys()).not.toContain("balanced");
  expect(await svc().setActive({ kind: "plan", id, active: true }, owner)).toEqual({ ok: true });
  expect(await publicKeys()).toContain("balanced");
  expect(await audits("plan.update")).toBe(2);
});

test("saving a dish's plans keeps its link to a retired plan", async () => {
  await svc().setActive({ kind: "plan", id: await balancedPlan(), active: false }, owner);
  expect(await svc().setDishPlans({ dishId: await idliDish(), planKeys: ["balanced", "vegetarian"] }, owner)).toEqual({ ok: true });
  expect(await links("D01-BF-V1")).toEqual(["balanced", "vegetarian"]);
});

test("setting a flag on another kitchen's row is not found, for every kind", async () => {
  const other = svc(await insertOrg());
  const size = await sizeNamed("balanced-medium-full");
  const rows = [
    ["plan", await balancedPlan(), "plans", "active"],
    ["meal_size", size.id, "meal_sizes", "active"],
    ["dish", await idliDish(), "dishes", "active"],
    ["category", await lunchCategory(), "dish_categories", "enabled"],
    ["ingredient", await idli(), "ingredients", "active"],
  ] as const;
  for (const [kind, id, table, column] of rows) {
    expect(await other.setActive({ kind, id, active: false }, owner)).toEqual({ ok: false, code: "not_found" });
    expect(await first(`select ${column} as flag from ${table} where id = '${id}'`)).toEqual({ flag: 1 });
    expect(await svc().setActive({ kind, id, active: false }, owner)).toEqual({ ok: true });
    expect(await first(`select ${column} as flag from ${table} where id = '${id}'`)).toEqual({ flag: 0 });
    expect(await audits(`${kind}.update`)).toBe(1);
  }
});

const planEdit = async (sizes: string[], name = "Balanced") => ({ id: await balancedPlan(), name, description: undefined, sizes });
const ticked = () => all("select s.size_key from plan_sizes s join plans p on p.id = s.plan_id where p.key = 'balanced' order by s.size_key");
const balancedSizes = async () => (await svc().staffPlans()).find((p) => p.key === "balanced")!.sizes;

test("a plan edit saves its name, description and sizes, is audited, and stays in its kitchen", async () => {
  const id = await balancedPlan();
  const edit = { id, name: "Everyday", description: undefined, sizes: ["small", "medium", "large"] };
  expect(await svc(await insertOrg()).updatePlan(edit, owner)).toEqual({ ok: false, code: "not_found" });
  expect(await audits("plan.update")).toBe(0);
  expect(await svc().updatePlan(edit, owner)).toEqual({ ok: true });
  expect((await svc().staffPlans()).find((p) => p.id === id)).toMatchObject({ name: "Everyday", description: null, sizes: [{ key: "small" }, { key: "medium" }, { key: "large" }] });
  expect(await audits("plan.update")).toBe(1);
});

const badgeOf = async () => (await svc().staffPlans()).find((p) => p.key === "balanced")!;

test("a plan saves its badge, clears it with empty text, and audits each save", async () => {
  const edit = await planEdit(["small", "medium", "large"]);
  expect(await svc().updatePlan({ ...edit, tagLabel: "Most popular", tagColor: "amber" }, owner)).toEqual({ ok: true });
  expect(await badgeOf()).toMatchObject({ tagLabel: "Most popular", tagColor: "amber" });
  expect(await svc().updatePlan({ ...edit, tagLabel: "New" }, owner)).toEqual({ ok: true });
  expect(await badgeOf()).toMatchObject({ tagLabel: "New", tagColor: "green" });
  expect(await svc().updatePlan({ ...edit, tagLabel: "", tagColor: "red" }, owner)).toEqual({ ok: true });
  expect(await badgeOf()).toMatchObject({ tagLabel: null, tagColor: null });
  expect(await audits("plan.update")).toBe(3);
});

test("another kitchen cannot set a plan's badge", async () => {
  const edit = { ...(await planEdit(["small", "medium", "large"])), tagLabel: "New", tagColor: "blue" as const };
  expect(await svc(await insertOrg()).updatePlan(edit, owner)).toEqual({ ok: false, code: "not_found" });
  expect(await badgeOf()).toMatchObject({ tagLabel: null, tagColor: null });
});

test("a plan saves the sizes it ticks, with no calorie or protein targets", async () => {
  await svc().setActive({ kind: "meal_size", id: (await sizeNamed("balanced-large-full")).id, active: false }, owner);
  expect(await svc().updatePlan(await planEdit(["medium", "small"]), owner)).toEqual({ ok: true });
  expect(await balancedSizes()).toEqual([
    { key: "small", name: "Small", active: true },
    { key: "medium", name: "Medium", active: true },
  ]);
  expect((await all("select name from pragma_table_info('plan_sizes')")).map((c) => c.name)).not.toEqual(expect.arrayContaining(["kcal"]));
});

test("unticking a size an active meal size uses is refused and names it", async () => {
  const before = await ticked();
  const res = await svc().updatePlan(await planEdit(["medium", "large"], "Renamed"), owner);
  expect(res).toMatchObject({ ok: false, code: "size_in_use", message: expect.stringContaining("Balanced Small") });
  expect(await ticked()).toEqual(before);
  expect((await svc().staffPlans()).find((p) => p.key === "balanced")!.name).toBe("Balanced");
  expect(await audits("plan.update")).toBe(0);
});

test("a plan cannot add a switched-off or unknown size, but keeps one it already ticks", async () => {
  await env.DB.prepare("insert into portion_sizes (id, created_at, updated_at, organization_id, key, name, scale, active) values ('psz_xl', 1, 1, ?, 'xl', 'XL', 130, 0)").bind(TEST_ORG).run();
  const current = ["small", "medium", "large"];
  for (const key of ["xl", "jumbo"]) {
    expect(await svc().updatePlan(await planEdit([...current, key]), owner)).toEqual({ ok: false, code: "invalid" });
    expect(await svc().createPlan({ ...newPlan, sizes: [key] }, owner)).toEqual({ ok: false, code: "invalid" });
  }
  await env.DB.prepare("update portion_sizes set active = 0 where key = 'small'").run();
  expect(await svc().updatePlan(await planEdit(current), owner)).toEqual({ ok: true });
  expect((await balancedSizes())[0]).toMatchObject({ key: "small", active: false });
});

test("a retired ingredient leaves the recipe picker, and a recipe already using it still saves", async () => {
  const id = await idli();
  await svc().setActive({ kind: "ingredient", id, active: false }, owner);
  const all = await kitchen().ingredients();
  expect(pickableIngredients(all, []).map((i) => i.id)).not.toContain(id);
  expect(pickableIngredients(all, [id]).map((i) => i.id)).toContain(id);
  expect(await svc().saveRecipe({ dishId: await idliDish(), planKey: "balanced", lines: [{ ingredientId: id, role: "C", grams: 90 }] }, owner)).toEqual({ ok: true });
});

test("a retired category takes no new dish, and a dish already in it can still be saved", async () => {
  const id = await chickenDish();
  await svc().setActive({ kind: "category", id: await lunchCategory(), active: false }, owner);
  expect(await svc().createDish(dish, owner)).toEqual({ ok: false, code: "invalid" });
  expect(await svc().updateDish({ ...dish, id, name: "Chicken Curry", veg: false, active: true }, owner)).toEqual({ ok: true });
  expect(await svc().updateDish({ ...dish, id: await idliDish(), active: true }, owner)).toEqual({ ok: false, code: "invalid" });
});

test("categories list their plans, dishes and servings, and take a new label and order", async () => {
  const lunch = (await svc().categories()).find((c) => c.key === "lunch")!;
  expect(lunch).toMatchObject({ label: "Lunch", active: true, dishes: 1 });
  expect(lunch.plans.length).toBe((await svc().staffPlans()).length);
  expect(lunch.servingsPerGu).toBeGreaterThan(0);
  expect(await svc(await insertOrg()).updateCategory({ id: lunch.id, label: "Tiffin", sortOrder: 9 }, owner)).toEqual({ ok: false, code: "not_found" });
  expect(await svc().updateCategory({ id: lunch.id, label: "Tiffin", sortOrder: 9 }, owner)).toEqual({ ok: true });
  expect((await svc().categories()).at(-1)).toMatchObject({ key: "lunch", label: "Tiffin", sortOrder: 9 });
  expect(await audits("category.update")).toBe(1);
});

test("a category's conversion is stored in hundredths, audited, and only by its own organisation", async () => {
  const lunch = async () => (await svc().categories()).find((c) => c.key === "lunch")!;
  const { id, label, sortOrder, servingsPerGu } = await lunch();
  const input = { id, label, sortOrder, servingsPerGu: 0.57 };
  expect(await svc(await insertOrg()).updateCategory(input, owner)).toEqual({ ok: false, code: "not_found" });
  expect((await lunch()).servingsPerGu).toBe(servingsPerGu);
  expect(await svc().updateCategory(input, owner)).toEqual({ ok: true });
  expect(await env.DB.prepare("SELECT tu_unit_size AS n FROM dish_categories WHERE id = ?").bind(id).first("n")).toBe(57);
  expect(await audits("category.update")).toBe(1);
  expect(await svc().updateCategory({ id, label, sortOrder }, owner)).toEqual({ ok: true });
  expect((await lunch()).servingsPerGu).toBe(0.57);
});

const newPlan = { name: "High Protein", description: undefined, image: undefined, sizes: ["small", "medium"], vegOnly: false };
const planId = (key: string) => idOf("plans", `key = '${key}'`);
const dishesOn = (key: string) =>
  all(`select d.code from dish_plans l join dishes d on d.id = l.dish_id join plans p on p.id = l.plan_id where p.key = '${key}' order by d.code`).then((r) => r.map((x) => x.code));

test("a new plan copies another plan's dishes and recipes, takes every category and can sell a size", async () => {
  expect(await svc().createPlan({ ...newPlan, copyFromPlanId: await planId("balanced") }, owner)).toEqual({ ok: true });
  const made = (await svc().staffPlans()).find((p) => p.name === "High Protein")!;
  expect(made).toMatchObject({ key: "high_protein", active: true, sizes: [{ key: "small", name: "Small", active: true }, { key: "medium", name: "Medium", active: true }] });
  expect(await dishesOn("high_protein")).toEqual(await dishesOn("balanced"));
  expect(await recipe("D01-LN-N1", "high_protein")).toEqual(await recipe("D01-LN-N1", "balanced"));
  expect(await offered("D01-LN-N1")).toContain("high_protein");
  const size = await sizeNamed("balanced-medium-full");
  expect(await svc().createMealSize({ name: "High Protein Medium", description: undefined, planId: made.id, tier: "medium", priceAed: 100, active: true, items: lines(size) }, owner)).toEqual({ ok: true });
  expect(await audits("plan.create")).toBe(1);
});

test("a vegetarian new plan leaves out what has meat, and a plan can start with no dishes", async () => {
  expect(await svc().createPlan({ ...newPlan, vegOnly: true, copyFromPlanId: await planId("balanced") }, owner)).toEqual({ ok: true });
  expect(await dishesOn("high_protein")).toContain("D01-BF-V1");
  expect(await dishesOn("high_protein")).not.toContain("D01-LN-N1");
  expect(await recipe("D01-LN-N1", "high_protein")).toEqual([]);
  expect(await svc().createPlan({ ...newPlan, name: "Keto" }, owner)).toEqual({ ok: true });
  expect(await dishesOn("keto")).toEqual([]);
});

test("a plan name is used once, and a plan is copied only from the same kitchen", async () => {
  expect(await svc().createPlan({ ...newPlan, name: "balanced" }, owner)).toEqual({ ok: false, code: "name_taken" });
  expect(await svc("org_other").createPlan({ ...newPlan, copyFromPlanId: await planId("balanced") }, owner)).toEqual({ ok: false, code: "invalid" });
  expect((await svc().staffPlans()).filter((p) => p.name === "High Protein")).toEqual([]);
});

const categoriesOf = async (key: string) => (await svc().staffPlans()).find((p) => p.key === key)!.categories;
const planCounts = (key: string) =>
  first<{ links: number; recipes: number }>(
    `select (select count(*) from dish_plans l join plans p on p.id = l.plan_id where p.key = '${key}') as links, (select count(*) from recipe_lines where plan_key = '${key}') as recipes`,
  );

test("a new plan takes only the ticked categories, with their dishes and recipes", async () => {
  expect(await svc().createPlan({ ...newPlan, categoryKeys: ["lunch"], copyFromPlanId: await planId("balanced") }, owner)).toEqual({ ok: true });
  expect(await categoriesOf("high_protein")).toEqual(["lunch"]);
  expect(await dishesOn("high_protein")).toContain("D01-LN-N1");
  expect(await dishesOn("high_protein")).not.toContain("D01-BF-V1");
  expect(await recipe("D01-BF-V1", "high_protein")).toEqual([]);
  expect(await svc().createPlan({ ...newPlan, name: "Keto", categoryKeys: ["supper"] }, owner)).toEqual({ ok: false, code: "invalid" });
});

test("a category leaves a plan only when no meal size of that plan uses it", async () => {
  const all = await categoriesOf("balanced");
  const without = all.filter((k) => k !== "lunch");
  const edit = await planEdit(["small", "medium", "large"], "Renamed");
  expect(await svc().updatePlan({ ...edit, categoryKeys: without }, owner)).toMatchObject({ ok: false, code: "category_in_use" });
  expect(await categoriesOf("balanced")).toEqual(all);
  expect((await svc().staffPlans()).find((p) => p.key === "balanced")!.name).toBe("Balanced");

  await svc().createPlan({ ...newPlan, categoryKeys: ["breakfast", "lunch"] }, owner);
  const made = { ...newPlan, id: await planId("high_protein") };
  expect(await svc().updatePlan({ ...made, categoryKeys: ["dinner"] }, owner)).toEqual({ ok: true });
  expect(await categoriesOf("high_protein")).toEqual(["dinner"]);
});

test("a plan that nothing uses is deleted, and its name starts clean", async () => {
  await svc().createPlan({ ...newPlan, copyFromPlanId: await planId("balanced") }, owner);
  const id = await planId("high_protein");
  expect((await planCounts("high_protein"))!.recipes).toBeGreaterThan(0);
  expect(await svc("org_other").deletePlan(id, owner)).toEqual({ ok: false, code: "not_found" });
  expect(await svc().deletePlan(id, owner)).toEqual({ ok: true });
  expect((await svc().staffPlans()).map((p) => p.key)).not.toContain("high_protein");
  expect(await planCounts("high_protein")).toEqual({ links: 0, recipes: 0 });
  expect(await offered("D01-LN-N1")).not.toContain("high_protein");
  expect(await audits("plan.delete")).toBe(1);
  await svc().createPlan(newPlan, owner);
  expect(await planCounts("high_protein")).toEqual({ links: 0, recipes: 0 });
});

test("a plan with a meal size or an order stays, with everything it has", async () => {
  const before = await planCounts("balanced");
  expect(await svc().deletePlan(await balancedPlan(), owner)).toEqual({ ok: false, code: "plan_in_use" });
  expect(await planCounts("balanced")).toEqual(before);

  await svc().createPlan({ ...newPlan, copyFromPlanId: await planId("balanced") }, owner);
  const made = await planCounts("high_protein");
  await env.DB.batch([
    env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name) values ('cus_1', 0, 0, ?, 'C')").bind(TEST_ORG),
    env.DB.prepare(`insert into orders (id, created_at, updated_at, organization_id, customer_id, plan_key, tier, days, start_date, price_per_day, total)
      values ('ord_1', 0, 0, ?, 'cus_1', 'high_protein', 'small', 6, '2026-12-14', 1, 6)`).bind(TEST_ORG),
  ]);
  expect(await svc().deletePlan(await planId("high_protein"), owner)).toEqual({ ok: false, code: "plan_in_use" });
  expect(await planCounts("high_protein")).toEqual(made);
  expect(await audits("plan.delete")).toBe(0);
});

const retiredCopy = async () => {
  await svc().createPlan({ ...newPlan, copyFromPlanId: await planId("balanced") }, owner);
  const id = await planId("high_protein");
  await svc().setActive({ kind: "plan", id, active: false }, owner);
  return id;
};
const rowsOfPlan = async (id: string) =>
  (await first<{ n: number }>(`select (select count(*) from plans where id = '${id}') + (select count(*) from plan_sizes where plan_id = '${id}')
    + (select count(*) from category_plans where plan_id = '${id}') + (select count(*) from dish_plans where plan_id = '${id}')
    + (select count(*) from recipe_lines where plan_key = 'high_protein') as n`))!.n;

test("deleting a retired plan nothing uses takes its sizes, dishes and recipes with it", async () => {
  const id = await retiredCopy();
  const balanced = await recipe("D01-LN-N1", "balanced");
  expect(await svc().deletePlan(id, owner)).toEqual({ ok: true });
  expect(await rowsOfPlan(id)).toBe(0);
  expect(await offered("D01-LN-N1")).not.toContain("high_protein");
  expect(await offered("D01-LN-N1")).toContain("balanced");
  expect(await recipe("D01-LN-N1", "balanced")).toEqual(balanced);
  expect(await audits("plan.delete")).toBe(1);
});

test("an order, inquiry, or unfinished checkout keeps a plan", async () => {
  const id = await retiredCopy();
  const before = await rowsOfPlan(id);
  const run = (query: string) => env.DB.prepare(query).run();
  await run(`insert into customers (id, created_at, updated_at, organization_id, name) values ('cus_t', 1, 1, '${TEST_ORG}', 'Asha')`);
  const uses = [
    ["orders", `insert into orders (id, created_at, updated_at, organization_id, customer_id, plan_key, tier, days, start_date, price_per_day, total) values ('ord_t', 1, 1, '${TEST_ORG}', 'cus_t', 'high_protein', 'small', 5, '2026-01-05', 1, 5)`],
    ["inquiries", `insert into inquiries (id, created_at, updated_at, organization_id, plan_interest) values ('inq_t', 1, 1, '${TEST_ORG}', 'high_protein')`],
    ["checkout_drafts", `insert into checkout_drafts (id, created_at, updated_at, organization_id, email, plan, portion, meals, days) values ('drf_t', 1, ${Date.now()}, '${TEST_ORG}', 'a@x.io', 'high_protein', 'small', 'full', 5)`],
  ];
  for (const [table, insert] of uses) {
    await run(insert);
    expect(await svc().deletePlan(id, owner)).toEqual({ ok: false, code: "plan_in_use" });
    expect(await rowsOfPlan(id)).toBe(before);
    await run(`delete from ${table}`);
  }
  // A dismissed checkout is off the staff list, so it no longer keeps the plan.
  await run(uses[2][1]);
  await run("update checkout_drafts set dismissed_at = 1");
  expect(await svc().deletePlan(id, owner)).toEqual({ ok: true });
  await run("delete from checkout_drafts");
});

const timeId = (key: string) => idOf("meal_times", `key = '${key}'`);
const timesOf = (planKey: string) =>
  all(`select t.key from plan_meal_times l join meal_times t on t.id = l.meal_time_id join plans p on p.id = l.plan_id where p.key = '${planKey}' order by t.sort_order`).then((r) => r.map((x) => x.key));
const allKeys = ["breakfast", "mid_morning", "lunch", "evening_snack", "dinner"];
const idsOf = (keys: string[]) => Promise.all(keys.map(timeId));
const staffTimes = async (key: string) => (await svc().staffPlans()).find((p) => p.key === key)!.mealTimes;

test("a plan with no meal time rows allows every meal time until its first save", async () => {
  const every = await idsOf(allKeys);
  expect(await timesOf("balanced")).toEqual([]);
  expect(await staffTimes("balanced")).toEqual(every);
  expect((await svc().mealSizeOptions()).plans.find((p) => p.key === "balanced")!.mealTimeIds).toEqual(every);
  const save = await detailsOf("balanced-medium-full");
  expect(await svc().updateMealSize({ ...save, priceAed: 91 }, owner)).toEqual({ ok: true });
  expect(await timesOf("balanced")).toEqual([]);
});

test("ticking and unticking meal times on a plan saves the rows, and the first save of an old plan writes every ticked time", async () => {
  expect(await svc().createPlan({ ...newPlan, mealTimes: await idsOf(["breakfast", "lunch"]) }, owner)).toEqual({ ok: true });
  expect(await timesOf("high_protein")).toEqual(["breakfast", "lunch"]);
  expect(await staffTimes("high_protein")).toEqual(await idsOf(["breakfast", "lunch"]));
  const edit = { ...newPlan, id: await planId("high_protein") };
  expect(await svc().updatePlan({ ...edit, mealTimes: await idsOf(["lunch", "dinner"]) }, owner)).toEqual({ ok: true });
  expect(await timesOf("high_protein")).toEqual(["lunch", "dinner"]);
  expect(await svc().updatePlan(edit, owner)).toEqual({ ok: true });
  expect(await timesOf("high_protein")).toEqual(["lunch", "dinner"]);
  expect(await svc().updatePlan({ ...edit, mealTimes: ["mtm_nothing"] }, owner)).toEqual({ ok: false, code: "invalid" });
  expect(await svc().createPlan({ ...newPlan, name: "Keto", mealTimes: ["mtm_nothing"] }, owner)).toEqual({ ok: false, code: "invalid" });

  const old = await planEdit(["small", "medium", "large"]);
  expect(await svc().updatePlan(old, owner)).toEqual({ ok: true });
  expect(await timesOf("balanced")).toEqual([]);
  expect(await svc().updatePlan({ ...old, mealTimes: await idsOf(allKeys) }, owner)).toEqual({ ok: true });
  expect(await timesOf("balanced")).toEqual(allKeys);
});

test("a meal time leaves a plan only when no active meal size of that plan uses it", async () => {
  const old = await planEdit(["small", "medium", "large"]);
  const without = await idsOf(allKeys.filter((k) => k !== "lunch"));
  const refused = await svc().updatePlan({ ...old, name: "Renamed", mealTimes: without }, owner);
  expect(refused).toMatchObject({ ok: false, code: "meal_time_in_use", message: expect.stringMatching(/^Used by .*Balanced.*\. Switch those meal sizes off first\.$/) });
  expect(await timesOf("balanced")).toEqual([]);
  expect((await svc().staffPlans()).find((p) => p.key === "balanced")!.name).toBe("Balanced");
  for (const m of (await svc().mealSizes()).filter((s) => s.planKey === "balanced")) await svc().setActive({ kind: "meal_size", id: m.id, active: false }, owner);
  expect(await svc().updatePlan({ ...old, mealTimes: without }, owner)).toEqual({ ok: true });
  expect(await timesOf("balanced")).toEqual(allKeys.filter((k) => k !== "lunch"));
});

test("a meal size is refused a meal time its plan does not allow, and a time it already has stays", async () => {
  const planRow = await planIdOf("balanced");
  const allowed = allKeys.filter((k) => k !== "dinner");
  for (const key of allowed) {
    await env.DB.prepare("insert into plan_meal_times (id, created_at, updated_at, organization_id, plan_id, meal_time_id) values (?, 1, 1, ?, ?, ?)")
      .bind(`pmt_${key}`, TEST_ORG, planRow, await timeId(key)).run();
  }
  const medium = await detailsOf("balanced-medium-full");
  const { id, ...fresh } = medium;
  const dinner = await timeId("dinner");
  const noDinner = fresh.items.filter((i) => i.mealTimeId !== dinner);
  expect(noDinner.length).toBe(fresh.items.length - 1);
  const refused = { ok: false, code: "meal_time_not_offered", message: expect.any(String) };
  expect(await svc().createMealSize({ ...fresh, name: "Plain", active: false }, owner)).toMatchObject(refused);
  expect(await svc().createMealSize({ ...fresh, name: "Plain", active: false, items: noDinner }, owner)).toEqual({ ok: true });
  const plain = (await svc().mealSizes()).find((s) => s.name === "Plain")!;
  const moved = plain.items.map((i, n) => ({ category: i.category, gu: i.gu, mealTimeId: n === 0 ? dinner : i.mealTimeId }));
  expect(await svc().updateMealSize({ ...fresh, id: plain.id, active: false, items: moved }, owner)).toMatchObject(refused);
  expect(await svc().updateMealSize({ ...fresh, id: plain.id, active: false, items: lines(plain) }, owner)).toEqual({ ok: true });
  // The medium size already has dinner, so a save that leaves it alone still works; restoring it is checked.
  expect(await svc().updateMealSize({ ...medium, priceAed: 95 }, owner)).toEqual({ ok: true });
  await svc().setActive({ kind: "meal_size", id, active: false }, owner);
  expect(await svc().setActive({ kind: "meal_size", id, active: true }, owner)).toMatchObject(refused);
  // Saving it back on is the same restore.
  expect(await svc().updateMealSize({ ...medium, active: true }, owner)).toMatchObject(refused);
  const options = (await svc().mealSizeOptions()).plans.find((p) => p.id === planRow)!;
  expect(options.mealTimeIds).toEqual(await idsOf(allowed));
});

test("a new plan copies the meal times of the plan it starts from, else takes every active one", async () => {
  await svc().createPlan({ ...newPlan, mealTimes: await idsOf(["breakfast", "dinner"]) }, owner);
  await svc().createPlan({ ...newPlan, name: "Keto", copyFromPlanId: await planId("high_protein") }, owner);
  expect(await timesOf("keto")).toEqual(["breakfast", "dinner"]);
  await env.DB.prepare("update meal_times set active = 0 where key = 'evening_snack'").run();
  await svc().createPlan({ ...newPlan, name: "Lean", copyFromPlanId: await balancedPlan() }, owner);
  expect(await timesOf("lean")).toEqual(allKeys.filter((k) => k !== "evening_snack"));
  await svc().createPlan({ ...newPlan, name: "Plain" }, owner);
  expect(await timesOf("plain")).toEqual(allKeys.filter((k) => k !== "evening_snack"));
});

test("dishless lists the categories a plan sells and has no dish for, with the sizes that sell them", async () => {
  await stockDishes(TEST_ORG);
  expect(await svc().dishless()).toEqual(new Map());
  await env.DB.prepare("update dishes set active = 0 where category = 'lunch'").run();
  const all = [...(await svc().dishless()).values()];
  expect(all.length).toBeGreaterThan(0);
  for (const list of all) expect(list).toEqual([{ category: expect.stringMatching(/lunch/i), sizes: expect.arrayContaining([expect.any(String)]), vegOnly: expect.any(Boolean) }]);
});

test("sale warnings: an empty size, a size nobody can order, food with no time, dishes with no recipe, no picture", async () => {
  await stockDishes(TEST_ORG);
  const plan = (await svc().staffPlans()).find((p) => p.key === "balanced")!;
  const texts = async () => {
    const sold = await createOrderService(getDb(env), TEST_ORG).mealSizes();
    return ((await svc().saleWarnings(new Set(sold.map((m) => m.id)))).get(plan.id) ?? []).map((n) => n.text).join("\n");
  };
  expect(await texts()).toMatch(/recipes for \d+ dishes|recipe for 1 dish/);
  expect(await texts()).not.toMatch(/cannot be ordered|is delivered|picture|Add a meal size/);

  const medium = await sizeNamed("balanced-medium-full");
  await env.DB.prepare("update meal_size_items set meal_time_id = null where meal_size_id = ?").bind(medium.id).run();
  expect(await texts()).toMatch(/Medium cannot be ordered/);
  expect(await texts()).toMatch(/Choose when .+ is delivered on Medium/);

  await env.DB.prepare("update meal_sizes set active = 0 where plan_id = ? and tier = 'medium'").bind(plan.id).run();
  expect(await texts()).toMatch(/Add a meal size for Medium/);

  await env.DB.prepare("update plans set key = 'test_plan', image = null where id = ?").bind(plan.id).run();
  expect(await texts()).toMatch(/Add a picture/);
});

test("a new category is switched on, on the plans it was made for, and takes dishes", async () => {
  const plan = (await svc().staffPlans()).find((p) => p.key === "balanced")!;
  const input = { label: "Iftar", servingsPerGu: 0.5, mealTimeIds: [await timeId("dinner")], planIds: [plan.id] };
  expect(await svc().createCategory(input, owner)).toEqual({ ok: true });
  expect(await svc().createCategory(input, owner)).toEqual({ ok: false, code: "name_taken" });
  const made = (await svc().categories()).find((c) => c.key === "iftar")!;
  expect(made).toMatchObject({ label: "Iftar", active: true, servingsPerGu: 0.5, plans: ["Balanced"], mealTimeIds: input.mealTimeIds });
  const dish = await svc().createDish({ name: "Dates and laban", category: "iftar", veg: true }, owner);
  expect(dish).toMatchObject({ ok: true });
  expect((await createKitchenService(getDb(env), TEST_ORG).day(0)).find((s) => s.key === "iftar")?.dishes.map((d) => d.name)).toEqual(["Dates and laban"]);
});

test("a meal size delivers a category only at a time the category allows, and a time in use stays ticked", async () => {
  const size = await sizeNamed("balanced-medium-full");
  const lunch = (await svc().categories()).find((c) => c.key === "lunch")!;
  const edit = { id: lunch.id, label: lunch.label, sortOrder: lunch.sortOrder };
  const [lunchTime, dinner] = [await timeId("lunch"), await timeId("dinner")];
  expect(await svc().updateCategory({ ...edit, mealTimeIds: [dinner] }, owner)).toMatchObject({ ok: false, code: "meal_time_in_use" });
  const items = size.items.map((i) => ({ category: i.category, mealTimeId: i.category === "lunch" ? dinner : i.mealTimeId, gu: i.gu }));
  expect(await svc().updateMealSize({ id: size.id, priceAed: size.priceAed, active: false, items }, owner)).toEqual({ ok: true });
  expect(await svc().updateCategory({ ...edit, mealTimeIds: [lunchTime] }, owner)).toEqual({ ok: true });
  expect(await svc().setActive({ kind: "meal_size", id: size.id, active: true }, owner)).toMatchObject({ ok: false, code: "meal_time_not_offered" });
  expect(await svc().updateMealSize({ id: size.id, priceAed: size.priceAed, active: true, items }, owner)).toMatchObject({ ok: false, code: "meal_time_not_offered" });
  expect(await svc().updateCategory({ ...edit, mealTimeIds: [] }, owner)).toEqual({ ok: true });
  expect(await svc().updateMealSize({ id: size.id, priceAed: size.priceAed, active: true, items }, owner)).toEqual({ ok: true });
});

test("a category's plans are edited on it, and a plan with a size on sale using it stays ticked", async () => {
  const balanced = (await svc().staffPlans()).find((p) => p.key === "balanced")!.id;
  const lunch = (await svc().categories()).find((c) => c.key === "lunch")!;
  expect(await svc().updateCategory({ id: lunch.id, label: lunch.label, sortOrder: lunch.sortOrder, planIds: [] }, owner)).toMatchObject({ ok: false, code: "category_in_use" });
  expect(await svc().createCategory({ label: "Suhoor", servingsPerGu: 1, mealTimeIds: [], planIds: [] }, owner)).toEqual({ ok: true });
  const made = (await svc().categories()).find((c) => c.key === "suhoor")!;
  expect(await svc().updateCategory({ id: made.id, label: "Sehri", sortOrder: made.sortOrder, planIds: [balanced] }, owner)).toEqual({ ok: true });
  expect((await svc().categories()).find((c) => c.key === "suhoor")).toMatchObject({ label: "Sehri", planIds: [balanced] });
});

test("a new category's own time reaches a plan that ticks its meal times, and not a plan that already ticks one of them", async () => {
  const balanced = (await svc().staffPlans()).find((p) => p.key === "balanced")!.id;
  const [lunchTime, dinner] = [await timeId("lunch"), await timeId("dinner")];
  await env.DB.prepare(`insert into plan_meal_times (id, created_at, updated_at, organization_id, plan_id, meal_time_id) select 'pmt_t', 0, 0, organization_id, id, ? from plans where id = ?`).bind(lunchTime, balanced).run();
  expect(await svc().createCategory({ label: "Iftar", servingsPerGu: 1, mealTimeIds: [dinner], planIds: [balanced] }, owner)).toEqual({ ok: true });
  expect((await timesOf("balanced")).sort()).toEqual(["dinner", "lunch"]);
  expect(await svc().createCategory({ label: "Suhoor", servingsPerGu: 1, mealTimeIds: [lunchTime, await timeId("breakfast")], planIds: [balanced] }, owner)).toEqual({ ok: true });
  expect((await timesOf("balanced")).sort()).toEqual(["dinner", "lunch"]);
});
