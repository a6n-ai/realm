import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, clearCatalogueStmts, importCatalogue, stockDishes, orgStmt, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { categoryOptions, createKitchenService } from "../service";

const owner = actorOf("usr_o", "Olive", "owner");
const svc = (org = TEST_ORG) => createKitchenService(getDb(env), org);
const run = (query: string) => env.DB.prepare(query).run();
const first = <T>(query: string) => env.DB.prepare(query).first<T>();
const ingredientId = async (key: string) => (await first<{ id: string }>(`select id from ingredients where key = '${key}'`))!.id;
const breakfast = async () => (await svc().day(1)).find((s) => s.code === "BF")!.dishes;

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
  expect(await svc().dish("D01-BF-V1")).toMatchObject({ slot: "BF", category: "breakfast", planKeys: ["balanced"], active: true });
});

test("a switched-off dish leaves the day but can still be opened", async () => {
  await run("update dishes set active = 0 where code = 'D01-BF-V1'");
  expect(await breakfast()).toEqual([]);
  expect(await svc().dish("D01-BF-V1")).toMatchObject({ active: false });
});

test("each size's grams follow its full-day meal size, else its scale", async () => {
  const at = async (size: string) => (await svc().dish("D01-BF-V1", size))!;
  const line = (d: Awaited<ReturnType<typeof at>>) => d.lines.find((l) => l.planKey === "balanced")!;
  expect(line(await at("small")).grams.small).toBeCloseTo(55.25, 0); // 65 g x 1.7 GU x 0.5
  expect((await at("small")).byPlan.balanced.kcal).toBeCloseTo(0.85 * 91);
  await run("update meal_size_items set tu_amount = 300 where category = 'breakfast' and meal_size_id in (select id from meal_sizes where key = 'balanced-large-full')");
  expect(line(await at("large"))).toMatchObject({ base: 65, grams: { medium: 65, large: 97.5 } });
  expect((await at("large")).byPlan.balanced.kcal).toBeCloseTo(1.5 * 91);
  await run(`insert into portion_sizes (id, created_at, updated_at, organization_id, key, name, scale, sort_order) values ('psz_xl', 0, 0, '${TEST_ORG}', 'xl', 'XL', 130, 9)`);
  expect(line(await at("xl")).grams.xl).toBeCloseTo(65 * 1.3, 1);
  expect((await at("xl")).byPlan.balanced.kcal).toBeCloseTo(1.3 * 91);
});

test("a plan with no full-day meal size for a size shows no price", async () => {
  await stockDishes(TEST_ORG);
  const large = async () => (await svc().plans()).find((p) => p.key === "balanced")!.sizes.find((s) => s.key === "large")!;
  expect((await large()).priceAed).toBe(100);
  await run("update meal_sizes set active = 0 where key = 'balanced-large-full'");
  expect((await large()).priceAed).toBeNull();
  expect(await svc("org_other").plans()).toEqual([]);
});

test("an unknown size falls back to the default", async () => {
  expect(await svc().dish("D01-BF-V1", "jumbo")).toEqual(await svc().dish("D01-BF-V1", "medium"));
  expect(await svc().day(1, "jumbo")).toEqual(await svc().day(1, "medium"));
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
  expect((await svc().day(1)).find((s) => s.code === "BF")).toMatchObject({ key: "breakfast", label: "Nashta" });
  expect((await categoryOptions(getDb(env), TEST_ORG)).find((c) => c.key === "breakfast")).toEqual({ key: "breakfast", code: "BF", label: "Nashta", active: true });
});

test("a kitchen with no category rows still offers the five meals", async () => {
  expect((await categoryOptions(getDb(env), "org_other")).map((c) => c.label)).toEqual(["Breakfast", "Mid-morning", "Lunch", "Evening snack", "Dinner"]);
});

test("a dish page's lines carry kcal and share at the chosen size, and each plan a breakdown", async () => {
  const d = (await svc().dish("D01-BF-V1", "small"))!;
  expect(d.size).toBe("small");
  const balanced = d.lines.filter((l) => l.planKey === "balanced");
  expect(balanced.reduce((t, l) => t + l.kcal, 0)).toBeCloseTo(d.byPlan.balanced.kcal, 5);
  expect(balanced.reduce((t, l) => t + l.share, 0)).toBe(100);
  expect(d.breakdown.balanced.totals).toEqual(d.byPlan.balanced);
  const { protein, carbs, fat } = d.breakdown.balanced.split;
  expect(protein + carbs + fat).toBe(100);
});

// Copies D01-BF-V1 (row, plan links, recipe lines) `n` times as other breakfasts, so a meal has enough peers for a median.
async function addBreakfastPeers(n: number) {
  const cols = async (table: string) => ((await env.DB.prepare(`pragma table_info(${table})`).all<{ name: string }>()).results ?? []).map((c) => c.name);
  const [dishCols, linkCols, lineCols] = await Promise.all([cols("dishes"), cols("dish_plans"), cols("recipe_lines")]);
  const pick = (all: string[], swap: Record<string, string>) => ({ into: all.map((c) => `"${c}"`).join(","), from: all.map((c) => swap[c] ?? `"${c}"`).join(",") });
  const orig = (await first<{ id: string }>("select id from dishes where code = 'D01-BF-V1'"))!.id;
  for (let i = 1; i <= n; i += 1) {
    const id = `dsh_peer${i}`;
    const d = pick(dishCols, { id: `'${id}'`, code: `'D09-BF-P${i}'`, option: `'P${i}'` });
    await run(`insert into dishes (${d.into}) select ${d.from} from dishes where id = '${orig}'`);
    const l = pick(linkCols, { id: `'dpl_peer${i}_' || plan_id`, dish_id: `'${id}'` });
    await run(`insert into dish_plans (${l.into}) select ${l.from} from dish_plans where dish_id = '${orig}'`);
    const r = pick(lineCols, { id: `'rcl_peer${i}_' || id`, dish_id: `'${id}'` });
    await run(`insert into recipe_lines (${r.into}) select ${r.from} from recipe_lines where dish_id = '${orig}'`);
  }
}

test("the peer median is the other active dishes of the same meal on that plan, and flags a dish far from it", async () => {
  await addBreakfastPeers(3);
  const before = (await svc().dish("D01-BF-V1"))!;
  expect(before.breakdown.balanced.peerMedian).toBeGreaterThan(0);
  expect(before.breakdown.balanced.warnings.find((w) => w.kind === "outlier")).toBeUndefined();

  await run("update recipe_lines set grams_m = grams_m * 8 where plan_key = 'balanced' and dish_id = (select id from dishes where code = 'D01-BF-V1')");
  const after = (await svc().dish("D01-BF-V1"))!;
  expect(after.breakdown.balanced.warnings.map((w) => w.kind)).toContain("outlier");
  expect(after.breakdown.balanced.peerMedian).toBe(before.breakdown.balanced.peerMedian);
});

test("a plan with no recipe lines warns when the dish is on it, and no peers means no median", async () => {
  await run("delete from recipe_lines where plan_key = 'balanced' and dish_id = (select id from dishes where code = 'D01-BF-V1')");
  const d = (await svc().dish("D01-BF-V1"))!;
  expect(d.breakdown.balanced.warnings).toEqual([{ kind: "no_recipe", text: expect.stringContaining("No recipe for") }]);
  expect((await svc().dish("D01-BF-V1"))!.breakdown.vegetarian.peerMedian).toBeNull();
});
