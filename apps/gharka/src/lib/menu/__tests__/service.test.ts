import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, clearCatalogueStmts, importCatalogue, insertOrg, orgStmt, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { createCatalogService } from "../../catalog/service";
import { createSettingsService } from "../../settings/service";
import { addItemSchema, calendarSchema, dayListSchema, replaceItemSchema, weekSchema, weekStartSchema } from "../schemas";
import { createMenuService, type DayList, withoutNames } from "../service";

// Monday 7 December 2026 in Dubai; Tuesday the 8th is day 1 of the cycle.
const MONDAY = "2026-12-07";
const TUESDAY = "2026-12-08";
const NOW = Date.parse("2026-12-06T20:30:00Z"); // 00:30 on Monday in Dubai

const owner = actorOf("usr_o", "Olive", "owner");
const svc = (org = TEST_ORG) => createMenuService(getDb(env), org, () => NOW);
const run = (query: string, ...args: unknown[]) => env.DB.prepare(query).bind(...args).run();
const first = <T>(query: string) => env.DB.prepare(query).first<T>();
const count = (table: string, where = "1 = 1") => first<{ n: number }>(`select count(*) as n from ${table} where ${where}`).then((r) => r!.n);
const idOf = async (table: string, where: string) => (await first<{ id: string }>(`select id from ${table} where ${where}`))!.id;
const dishId = (code: string) => idOf("dishes", `code = '${code}'`);
const dayOf = async (date: string) => (await svc().week(MONDAY)).days.find((d) => d.date === date)!;
const itemOf = async (date: string, code: string) => (await dayOf(date)).items.find((i) => i.code === code)!;
const deliverOn = (...deliveryDays: number[]) =>
  createSettingsService(getDb(env), TEST_ORG, () => NOW).saveGeneral({ timeZone: "Asia/Dubai", deliveryDays, cutoffHour: 21 }, owner);

/** A dish with 100 g of one ingredient for each plan it is linked to. */
async function seedDish(code: string, cycle: number, category: string, option: string, veg: boolean, plans = veg ? ["balanced", "vegetarian"] : ["balanced"]) {
  const id = `dsh_${code}`;
  await run(
    `insert into dishes (id, created_at, updated_at, organization_id, code, cycle_day, slot, category, option, name, veg) values (?, 1, 1, ?, ?, ?, '', ?, ?, ?, ?)`,
    id, TEST_ORG, code, cycle, category, option, code, veg ? 1 : 0,
  );
  for (const plan of plans) {
    await link(id, plan);
    await run(
      `insert into recipe_lines (id, created_at, updated_at, organization_id, dish_id, plan_key, role, ingredient_id, grams_s, grams_m, grams_l)
       select ?, 1, 1, ?, ?, ?, 'C', id, 850, 1000, 1150 from ingredients where key = ?`,
      `rcl_${code}_${plan}`, TEST_ORG, id, plan, veg ? "idli" : "chicken",
    );
  }
}
const link = (dish: string, plan: string) =>
  run(
    `insert into dish_plans (id, created_at, updated_at, organization_id, dish_id, plan_id) select ?, 1, 1, ?, ?, id from plans where key = ?`,
    `dpl_${dish}_${plan}`, TEST_ORG, dish, plan,
  );

/** With the two imported dishes, every meal of day 1 for both plans. Lunch has four vegetarian and two other dishes. */
async function seedDayOne() {
  await seedDish("D01-S1-V1", 1, "mid_morning", "V1", true);
  for (const o of ["V4", "V3", "V2", "V1"]) await seedDish(`D01-LN-${o}`, 1, "lunch", o, true);
  await seedDish("D01-LN-N2", 1, "lunch", "N2", false);
  await seedDish("D01-S2-V1", 1, "evening_snack", "V1", true);
  await seedDish("D01-DN-V1", 1, "dinner", "V1", true);
  await seedDish("D01-DN-N1", 1, "dinner", "N1", false);
}

async function seedOrder(id: string, name: string, mealSize: string | null, date = TUESDAY, status = "scheduled", meals = "lunch,dinner") {
  const size = mealSize ? await idOf("meal_sizes", `key = '${mealSize}'`) : null;
  const [plan, tier = "medium"] = (mealSize ?? "balanced").split(/-(small|medium|large)-/);
  await run(`insert into customers (id, created_at, updated_at, organization_id, name) values (?, 1, 1, ?, ?)`, `cus_${id}`, TEST_ORG, name);
  await run(
    `insert into orders (id, created_at, updated_at, organization_id, customer_id, plan_key, tier, meals, days, start_date, price_per_day, total, meal_size_id)
     values (?, 1, 1, ?, ?, ?, ?, ?, 1, ?, 1, 1, ?)`,
    id, TEST_ORG, `cus_${id}`, plan, tier, meals, date, size,
  );
  await run(
    `insert into deliveries (id, created_at, updated_at, organization_id, order_id, date, status, cutoff_at) values (?, 1, 1, ?, ?, ?, ?, 1)`,
    `dlv_${id}`, TEST_ORG, id, date, status,
  );
}

beforeAll(applyMigrations);
beforeEach(async () => {
  await env.DB.batch([
    ...["meal_selections", "menu_items", "menu_weeks", "deliveries", "order_activity", "orders", "customer_addresses", "customers", "app_settings", "holidays"].map((t) => env.DB.prepare(`delete from ${t}`)),
    ...clearCatalogueStmts(),
    env.DB.prepare("delete from users"),
    env.DB.prepare("insert into users (id, name, email, status, created_at, updated_at) values ('usr_o', 'Olive', 'o@x.io', 'active', 1, 1)"),
    orgStmt(),
  ]);
  await importCatalogue(TEST_ORG);
  // The seeded periods sell every weekday; these tests set the delivery days in Settings.
  await run("delete from duration_packages");
});

/** One released Tuesday with Asha's delivery still open to changes. */
async function releasedForAsha() {
  await deliverOn(2);
  await seedDayOne();
  await svc().fill(MONDAY, owner);
  await seedOrder("ord_a", "Asha", "balanced-medium-full");
  await run("update deliveries set cutoff_at = ? where order_id = 'ord_a'", NOW + 1000);
  expect(await svc().release(MONDAY, owner)).toEqual({ ok: true });
}

test("a customer's choice reaches their day and the kitchen list, and a removed dish falls back to the default", async () => {
  await releasedForAsha();
  const meals = (await svc().orderDay("ord_a", TUESDAY))!;
  const meal = meals.find((m) => m.options.length > 1)!;
  const other = meal.options.find((o) => o.dishId !== meal.dishId)!;
  const cooked = async () => (await svc().dayList(TUESDAY)).rows.find((r) => r.orderId === "ord_a" && r.category === meal.key)!.dishId;

  expect(await svc().choose("ord_a", TUESDAY, meal.key, "dsh_nope", owner)).toEqual({ ok: false, code: "not_offered" });
  expect(await svc().choose("ord_a", TUESDAY, meal.key, other.dishId, owner)).toEqual({ ok: true });
  expect((await svc().orderDay("ord_a", TUESDAY))!.find((m) => m.key === meal.key)).toMatchObject({ dishId: other.dishId, chosen: true });
  expect(await cooked()).toBe(other.dishId);

  const item = await first<{ id: string }>(`select id from menu_items where dish_id = '${other.dishId}' and day_of_week = 'tue'`);
  await svc().removeItem(item!.id, owner);
  expect(await cooked()).not.toBe(other.dishId);
});

test("the public menu shows a released day's dishes, and nothing while the week is a draft", async () => {
  await deliverOn(2);
  await seedDayOne();
  await svc().fill(MONDAY, owner);
  expect(await svc().publicDay(TUESDAY)).toBeNull();
  await run("update menu_weeks set status = 'released'");
  const meals = (await svc().publicDay(TUESDAY))!;
  const { results: items } = await env.DB.prepare("select dish_id from menu_items where day_of_week = 'tue'").all<{ dish_id: string }>();
  expect(meals.flatMap((m) => m.dishIds).sort()).toEqual(items.map((i) => i.dish_id).sort());
  await svc().removeItem((await first<{ id: string }>(`select id from menu_items where dish_id = '${items[0].dish_id}' and day_of_week = 'tue'`))!.id, owner);
  expect((await svc().publicDay(TUESDAY))!.flatMap((m) => m.dishIds)).not.toContain(items[0].dish_id);
});

test("a customer's meals are headed by the meal time, with the category only where two share a time", async () => {
  await releasedForAsha();
  await run("update dish_categories set label = 'Curry' where key = 'lunch'");
  const headings = async () => new Map((await svc().orderDay("ord_a", TUESDAY))!.map((m) => [m.key, m.category]));
  expect((await headings()).get("lunch")).toBe("Lunch");
  await run("insert into category_meal_times (id, created_at, updated_at, organization_id, category_id, meal_time_id) select 'cmt_d', 0, 0, c.organization_id, c.id, t.id from dish_categories c join meal_times t on t.organization_id = c.organization_id and t.key = 'lunch' where c.key = 'dinner'");
  expect((await headings()).get("lunch")).toBe("Lunch · Curry");
  expect((await headings()).get("dinner")).toBe("Lunch · Dinner");
});

test("a category delivered at two times has its own dishes, default and choice at each, and folds back to one", async () => {
  await releasedForAsha();
  const catalog = createCatalogService(getDb(env), TEST_ORG, undefined, () => NOW);
  const timeId = (key: string) => idOf("meal_times", `key = '${key}' and organization_id = '${TEST_ORG}'`);
  const deliver = async (...keys: string[]) => {
    const c = (await catalog.categories()).find((x) => x.key === "lunch")!;
    expect(await catalog.updateCategory({ id: c.id, label: c.label, sortOrder: c.sortOrder, mealTimeIds: await Promise.all(keys.map(timeId)) }, owner)).toEqual({ ok: true });
  };
  const before = (await dayOf(TUESDAY)).items;
  const meal = (await svc().orderDay("ord_a", TUESDAY))!.find((m) => m.key === "lunch")!;
  const [second, third] = meal.options.filter((o) => o.dishId !== meal.dishId);
  expect(await svc().choose("ord_a", TUESDAY, "lunch", second!.dishId, owner)).toEqual({ ok: true });

  await deliver("lunch", "dinner");
  const lunches = async () => new Map((await svc().orderDay("ord_a", TUESDAY))!.filter((m) => m.key.startsWith("lunch")).map((m) => [m.key, m.dishId]));
  // What was on the menu and what the customer had chosen holds at both times.
  expect(await lunches()).toEqual(new Map([["lunch@lunch", second!.dishId], ["lunch@dinner", second!.dishId]]));
  expect((await svc().week(MONDAY)).categories.map((c) => c.key)).toEqual(expect.arrayContaining(["lunch@lunch", "lunch@dinner"]));

  expect(await svc().choose("ord_a", TUESDAY, "lunch@dinner", third!.dishId, owner)).toEqual({ ok: true });
  expect(await lunches()).toEqual(new Map([["lunch@lunch", second!.dishId], ["lunch@dinner", third!.dishId]]));
  const cooked = (await svc().dayList(TUESDAY)).rows.filter((r) => r.category.startsWith("lunch"));
  expect(cooked.map((r) => [r.category, r.dishId]).sort()).toEqual([["lunch@dinner", third!.dishId], ["lunch@lunch", second!.dishId]]);

  const items = async () => (await dayOf(TUESDAY)).items;
  const atDinner = (await items()).find((i) => i.category === "lunch@dinner" && !i.isDefault)!;
  expect(await svc().setDefault(atDinner.id, owner)).toEqual({ ok: true });
  expect((await items()).filter((i) => i.category === "lunch@dinner" && i.isDefault).map((i) => i.id)).toEqual([atDinner.id]);
  expect((await items()).filter((i) => i.category === "lunch@lunch" && i.isDefault)).toHaveLength(1);

  expect(await svc().removeItem(atDinner.id, owner)).toEqual({ ok: true });
  expect(await svc().addItem({ date: TUESDAY, dishId: atDinner.dishId }, owner)).toEqual({ ok: false, code: "invalid" });
  expect(await svc().addItem({ date: TUESDAY, dishId: atDinner.dishId, slot: "lunch@dinner" }, owner)).toEqual({ ok: true });

  await deliver("lunch");
  expect((await items()).map((i) => [i.category, i.dishId]).sort()).toEqual(before.map((i) => [i.category, i.dishId]).sort());
  expect(await lunches()).toEqual(new Map([["lunch", second!.dishId]]));
});

test("a week filled for a category with two times has the dishes at each", async () => {
  await deliverOn(2);
  await seedDayOne();
  const catalog = createCatalogService(getDb(env), TEST_ORG, undefined, () => NOW);
  const c = (await catalog.categories()).find((x) => x.key === "lunch")!;
  const ids = await Promise.all(["lunch", "dinner"].map((k) => idOf("meal_times", `key = '${k}' and organization_id = '${TEST_ORG}'`)));
  expect(await catalog.updateCategory({ id: c.id, label: c.label, sortOrder: c.sortOrder, mealTimeIds: ids }, owner)).toEqual({ ok: true });
  expect(await svc().fill(MONDAY, owner)).toEqual({ ok: true });
  const items = (await dayOf(TUESDAY)).items;
  const at = (slot: string) => items.filter((i) => i.category === slot).map((i) => [i.code, i.isDefault]);
  expect(at("lunch@lunch").length).toBeGreaterThan(1);
  expect(at("lunch@dinner")).toEqual(at("lunch@lunch"));
  expect(at("lunch")).toEqual([]);
});

async function deliverLunchAt(now: number, ...keys: string[]) {
  const catalog = createCatalogService(getDb(env), TEST_ORG, undefined, () => now);
  const c = (await catalog.categories()).find((x) => x.key === "lunch")!;
  const ids = await Promise.all(keys.map((k) => idOf("meal_times", `key = '${k}' and organization_id = '${TEST_ORG}'`)));
  expect(await catalog.updateCategory({ id: c.id, label: c.label, sortOrder: c.sortOrder, mealTimeIds: ids }, owner)).toEqual({ ok: true });
}

test("changing a category's times leaves past weeks as they were cooked", async () => {
  await releasedForAsha();
  const stored = () => env.DB.prepare("select id, meal_time_id, dish_id from menu_items order by id").all().then((r) => r.results);
  const before = await stored();
  const lunchDish = async () => (await svc().dayList(TUESDAY)).rows.filter((r) => r.category.startsWith("lunch")).map((r) => r.dishId);
  const [cooked] = await lunchDish();
  expect(cooked).toBeTruthy();

  const twoWeeksOn = NOW + 14 * 86_400_000;
  await deliverLunchAt(twoWeeksOn, "lunch", "dinner");
  expect(await stored()).toEqual(before);
  expect(await lunchDish()).toEqual([cooked, cooked]);
  await deliverLunchAt(twoWeeksOn, "dinner");
  expect(await stored()).toEqual(before);
});

test("swapping one of a category's times for another keeps the customer's choice", async () => {
  await releasedForAsha();
  const meal = (await svc().orderDay("ord_a", TUESDAY))!.find((m) => m.key === "lunch")!;
  const other = meal.options.find((o) => o.dishId !== meal.dishId)!;
  await deliverLunchAt(NOW, "lunch", "dinner");
  expect(await svc().choose("ord_a", TUESDAY, "lunch@lunch", other.dishId, owner)).toEqual({ ok: true });
  await deliverLunchAt(NOW, "breakfast", "dinner");
  const moved = await first<{ dish_id: string }>(`select s.dish_id from meal_selections s join meal_times t on t.id = s.meal_time_id where t.key = 'breakfast'`);
  expect(moved?.dish_id).toBe(other.dishId);
});

test("a category left with two times by the old form keeps its menu when it is set back to one", async () => {
  await releasedForAsha();
  const before = (await dayOf(TUESDAY)).items;
  await run("insert into category_meal_times (id, created_at, updated_at, organization_id, category_id, meal_time_id) select 'cmt_old_' || t.key, 0, 0, c.organization_id, c.id, t.id from dish_categories c join meal_times t on t.organization_id = c.organization_id and t.key in ('lunch', 'dinner') where c.key = 'lunch'");
  await deliverLunchAt(NOW, "lunch");
  expect((await dayOf(TUESDAY)).items).toEqual(before);
});

test("a choice is refused on a paused day and after the cut-off", async () => {
  await releasedForAsha();
  const meal = (await svc().orderDay("ord_a", TUESDAY))!.find((m) => m.options.length > 1)!;
  const pick = () => svc().choose("ord_a", TUESDAY, meal.key, meal.options[1]!.dishId, owner);
  await run("update deliveries set status = 'paused' where order_id = 'ord_a'");
  expect(await pick()).toEqual({ ok: false, code: "too_late" });
  await run("update deliveries set status = 'scheduled', cutoff_at = ? where order_id = 'ord_a'", NOW - 1);
  expect(await pick()).toEqual({ ok: false, code: "too_late" });
  expect(await count("meal_selections")).toBe(0);
});

test("a dish choice is logged on the order, and a refused one is not", async () => {
  await releasedForAsha();
  const meal = (await svc().orderDay("ord_a", TUESDAY))!.find((m) => m.options.length > 1)!;
  const dish = meal.options[1]!;
  expect(await svc().choose("ord_a", TUESDAY, meal.key, dish.dishId, owner)).toEqual({ ok: true });
  const log = await first<{ data: string; created_by: string }>(`select data, created_by from order_activity where order_id = 'ord_a' and type = 'meal'`);
  expect(JSON.parse(log!.data)).toEqual({ date: TUESDAY, meal: meal.category, dish: dish.name });
  expect(log!.created_by).toBe("usr_o");

  await run("update deliveries set cutoff_at = ? where order_id = 'ord_a'", NOW - 1);
  expect(await svc().choose("ord_a", TUESDAY, meal.key, dish.dishId, owner)).toEqual({ ok: false, code: "too_late" });
  expect(await count("order_activity", "type = 'meal'")).toBe(1);
});

test("a week defaults to this Monday in the kitchen's time zone, and starts empty", async () => {
  const week = await svc().week();
  expect(week).toMatchObject({ weekStart: MONDAY, today: MONDAY, status: null, missing: [] });
  expect(week.days.map((d) => [d.date, d.day, d.delivery, d.items.length])).toEqual([
    [MONDAY, "mon", true, 0],
    [TUESDAY, "tue", true, 0],
    ["2026-12-09", "wed", true, 0],
    ["2026-12-10", "thu", true, 0],
    ["2026-12-11", "fri", true, 0],
    ["2026-12-12", "sat", true, 0],
    ["2026-12-13", "sun", false, 0],
  ]);
  // A server function called with no data reaches the schema as undefined.
  expect([weekSchema.parse(undefined), dayListSchema.parse(undefined)]).toEqual([{}, {}]);
  expect(() => weekStartSchema.parse({ weekStart: TUESDAY })).toThrow();
  expect(() => addItemSchema.parse({ date: "2026-02-30", dishId: "x" })).toThrow();
});

test("fill copies the cycle day, vegetarian options first, with N1 or V1 as the default", async () => {
  await seedDayOne();
  expect(await svc().fill(MONDAY, owner)).toEqual({ ok: true });
  const items = (await dayOf(TUESDAY)).items;
  expect(items.map((i) => [i.category, i.code, i.position, i.isDefault])).toEqual([
    ["breakfast", "D01-BF-V1", 0, true],
    ["mid_morning", "D01-S1-V1", 0, true],
    ["lunch", "D01-LN-V1", 0, false],
    ["lunch", "D01-LN-V2", 1, false],
    ["lunch", "D01-LN-V3", 2, false],
    ["lunch", "D01-LN-V4", 3, false],
    ["lunch", "D01-LN-N1", 4, true],
    ["lunch", "D01-LN-N2", 5, false],
    ["evening_snack", "D01-S2-V1", 0, true],
    ["dinner", "D01-DN-V1", 0, false],
    ["dinner", "D01-DN-N1", 1, true],
  ]);
  expect(items[2]).toMatchObject({ name: "D01-LN-V1", veg: true, planKeys: ["balanced", "vegetarian"] });
  expect((await svc().week(MONDAY)).status).toBe("draft");
  // The first delivery is Monday: 9 PM on Sunday in Dubai.
  expect(await first("select food_category, order_cutoff from menu_weeks")).toEqual({ food_category: "tiffin", order_cutoff: Date.parse("2026-12-06T17:00:00Z") });
  expect(await count("audit_log", "action = 'menu_week.fill'")).toBe(1);
});

test("fill follows the cycle length staff set", async () => {
  await seedDish("D07-LN-V1", 7, "lunch", "V1", true);
  await run("update kitchen_settings set data = json_set(data, '$.menuCycleDays', 7)");
  await svc().fill(MONDAY, owner);
  // With a 7-day cycle Monday the 7th is day 7, not day 14.
  expect((await dayOf(MONDAY)).items.map((i) => i.code)).toEqual(["D07-LN-V1"]);
});

test("a switched-off N1 passes the default to the next non-vegetarian dish", async () => {
  await seedDayOne();
  await seedDish("D01-DN-N2", 1, "dinner", "N2", false);
  await run("update dishes set active = 0 where code like 'D01-%-N1'");
  await svc().fill(MONDAY, owner);
  const defaults = (await dayOf(TUESDAY)).items.filter((i) => i.isDefault && (i.category === "lunch" || i.category === "dinner"));
  expect(defaults.map((i) => i.code)).toEqual(["D01-LN-N2", "D01-DN-N2"]);
});

test("fill uses only the business's delivery days and skips holidays and switched-off dishes", async () => {
  await seedDayOne();
  await seedDish("D02-LN-V1", 2, "lunch", "V1", true);
  await seedDish("D06-LN-V1", 6, "lunch", "V1", true); // Sunday the 13th
  await run("update dishes set active = 0 where code = 'D01-S1-V1'");
  await deliverOn(0, 2, 3);
  await createSettingsService(getDb(env), TEST_ORG, () => NOW).addHoliday({ date: "2026-12-09", name: "Closed" }, owner);
  await svc().fill(MONDAY, owner);
  const days = (await svc().week(MONDAY)).days;
  expect(days.filter((d) => d.items.length).map((d) => d.day)).toEqual(["tue", "sun"]);
  expect(days[1].items.some((i) => i.code === "D01-S1-V1")).toBe(false);
});

test("a week is filled once, and a week without a delivery day not at all", async () => {
  await seedDayOne();
  await svc().fill(MONDAY, owner);
  const rows = await count("menu_items");
  expect(await svc().fill(MONDAY, owner)).toEqual({ ok: false, code: "exists" });
  expect(await count("menu_items")).toBe(rows);
  expect(await count("menu_weeks")).toBe(1);
  expect(await count("audit_log", "action = 'menu_week.fill'")).toBe(1);

  await createSettingsService(getDb(env), TEST_ORG, () => NOW).addHoliday({ date: "2026-12-15", name: "Closed" }, owner);
  await deliverOn(2);
  expect(await svc().fill("2026-12-14", owner)).toEqual({ ok: false, code: "no_delivery_days" });
});

test("a week with an empty meal is not released, and the refusal names the date, meal and plan", async () => {
  await deliverOn(2);
  await seedDayOne();
  await run("update dishes set active = 0 where code like 'D01-LN-V%'");
  await svc().fill(MONDAY, owner);
  await seedOrder("ord_v", "Vera", "vegetarian-medium-full");
  const missing = [{ date: TUESDAY, category: "lunch", categoryLabel: "Lunch", planKey: "vegetarian", planName: "Vegetarian", fix: "dish" }];
  expect(await svc().release(MONDAY, owner)).toEqual({ ok: false, code: "incomplete", missing });
  expect(await svc().week(MONDAY)).toMatchObject({ status: "draft", missing });

  await run("update dishes set active = 1 where code = 'D01-LN-V1'");
  expect(await svc().addItem({ date: TUESDAY, dishId: await dishId("D01-LN-V1") }, owner)).toEqual({ ok: true });
  expect(await svc().release(MONDAY, owner)).toEqual({ ok: true });
  expect(await svc().week(MONDAY)).toMatchObject({ status: "released", releasedAt: NOW, missing: [] });
  expect(await svc().release(MONDAY, owner)).toEqual({ ok: false, code: "released" });
  expect(await count("audit_log", "action = 'menu_week.release'")).toBe(1);
});

test("release also checks a date with a scheduled delivery that is no longer a delivery day", async () => {
  await deliverOn(2);
  await seedDayOne();
  await svc().fill(MONDAY, owner);
  await seedOrder("ord_w", "Wen", "balanced-medium-full", "2026-12-09");
  await seedOrder("ord_p", "Paused", "balanced-medium-full", "2026-12-10", "paused");

  const refused = await svc().release(MONDAY, owner);
  expect(refused).toMatchObject({ ok: false, code: "incomplete" });
  expect([...new Set(!refused.ok && refused.code === "incomplete" ? refused.missing.map((m) => m.date) : [])]).toEqual(["2026-12-09"]);
});

test.each([
  ["plan", "update plans set active = 0 where key = 'vegetarian'"],
  ["meal size", "update meal_sizes set active = 0 where key = 'vegetarian-medium-full'"],
])("release still checks a retired %s while a delivery is scheduled on it", async (_what, retire) => {
  await deliverOn(2);
  await seedDayOne();
  await run("update dishes set active = 0 where code like 'D01-LN-V%'");
  await svc().fill(MONDAY, owner);
  // Every other vegetarian size is off, so only this one can ask for a vegetarian meal.
  await run("update meal_sizes set active = 0 where key like 'vegetarian-%' and key <> 'vegetarian-medium-full'");
  await seedOrder("ord_v", "Vera", "vegetarian-medium-full");
  await run(retire);

  expect(await svc().release(MONDAY, owner)).toMatchObject({ ok: false, code: "incomplete", missing: [{ date: TUESDAY, category: "lunch", planKey: "vegetarian" }] });
  await run("update deliveries set status = 'paused'");
  expect(await svc().release(MONDAY, owner)).toEqual({ ok: true });
});

test("a dish with no recipe lines for a plan is not served to it", async () => {
  await deliverOn(2);
  await seedDayOne();
  await svc().fill(MONDAY, owner);
  await seedOrder("ord_v", "Vera", "vegetarian-medium-full");
  await run("delete from recipe_lines where dish_id like 'dsh_D01-DN-%' and plan_key = 'vegetarian'");

  const missing = [{ date: TUESDAY, category: "dinner", categoryLabel: "Dinner", planKey: "vegetarian", planName: "Vegetarian", fix: "recipe" }];
  expect(await svc().release(MONDAY, owner)).toEqual({ ok: false, code: "incomplete", missing });

  await run("update menu_weeks set status = 'released'");
  const list = await svc().dayList(TUESDAY);
  expect(list.rows.map((r) => r.category)).toEqual(["lunch"]);
  expect(list.warnings).toMatchObject([{ customerName: "Vera", reason: "no_dish", category: "dinner" }]);
  // The week screen still shows the link.
  expect((await itemOf(TUESDAY, "D01-DN-V1")).planKeys).toEqual(["balanced", "vegetarian"]);
});

test("a plan with no dish for a meal on a day holds up the release, whoever ordered", async () => {
  await deliverOn(2);
  await seedDayOne();
  await run("update dishes set active = 0 where code like 'D01-LN-V%'");
  await svc().fill(MONDAY, owner);
  expect((await svc().week(MONDAY)).missing).toMatchObject([{ category: "lunch", planKey: "vegetarian", fix: "dish" }]);
  expect(await svc().release(MONDAY, owner)).toMatchObject({ ok: false, code: "incomplete" });
});

test("fill missing dishes repeats a plan's dishes from the start of its cycle", async () => {
  await deliverOn(2, 3, 4);
  await seedDayOne();
  await seedDish("D02-LN-V1", 2, "lunch", "V1", true);
  await svc().fill(MONDAY, owner);
  await run("delete from menu_items where day_of_week <> 'tue'");
  expect((await svc().week(MONDAY)).missing.some((m) => m.fix === "repeat")).toBe(true);
  expect(await svc().release(MONDAY, owner)).toMatchObject({ ok: false, code: "incomplete" });

  const res = await svc().fillGaps(MONDAY, owner);
  expect(res).toMatchObject({ ok: true, missing: [] });
  const lunch = async (date: string) => (await dayOf(date)).items.filter((i) => i.category === "lunch").map((i) => i.code);
  expect(await lunch("2026-12-09")).toEqual(["D02-LN-V1"]);
  expect((await lunch("2026-12-10")).sort()).toEqual(["D01-LN-N1", "D01-LN-N2", "D01-LN-V1", "D01-LN-V2", "D01-LN-V3", "D01-LN-V4"]);
  const thursday = (await dayOf("2026-12-10")).items.filter((i) => i.category === "lunch" && i.isDefault);
  expect(thursday.map((i) => i.code)).toEqual(["D01-LN-N1"]);
  expect(await svc().fillGaps(MONDAY, owner)).toEqual({ ok: true, added: 0, missing: [] });
  expect(await svc().release(MONDAY, owner)).toEqual({ ok: true });
});

test("fill missing dishes follows the plan's cycle days, restarts after the last, and leaves out dishes with no cycle day", async () => {
  await deliverOn(2, 3, 4);
  await seedDayOne();
  await seedDish("APP-LN-X", 0, "lunch", "N9", false, ["vegetarian"]);
  await svc().fill(MONDAY, owner);
  await run("delete from menu_items where day_of_week <> 'tue'");
  expect((await svc().week(MONDAY)).missing.filter((m) => m.planKey === "vegetarian").every((m) => m.fix === "repeat")).toBe(true);
  await svc().fillGaps(MONDAY, owner);
  const lunch = async (date: string) => (await dayOf(date)).items.filter((i) => i.category === "lunch").map((i) => i.code);
  expect((await lunch("2026-12-09")).filter((c) => c === "APP-LN-X")).toEqual([]);
  expect(await lunch("2026-12-09")).toEqual(expect.arrayContaining(["D01-LN-V1", "D01-LN-V2", "D01-LN-V3", "D01-LN-V4"]));
});

test("a plan whose only dish for a meal has no cycle day gets a cycle gap and nothing is filled", async () => {
  await deliverOn(2, 3);
  await seedDayOne();
  await run("delete from dish_plans where dish_id in (select id from dishes where category = 'lunch') and plan_id = (select id from plans where key = 'vegetarian')");
  await seedDish("APP-LN-Y", 0, "lunch", "N9", true, ["vegetarian"]);
  await svc().fill(MONDAY, owner);
  const lunchGaps = async () => (await svc().week(MONDAY)).missing.filter((m) => m.planKey === "vegetarian" && m.category === "lunch");
  expect((await lunchGaps()).length).toBeGreaterThan(0);
  expect((await lunchGaps()).every((m) => m.fix === "cycle")).toBe(true);
  await svc().fillGaps(MONDAY, owner);
  expect((await lunchGaps()).every((m) => m.fix === "cycle")).toBe(true);
  expect((await dayOf("2026-12-09")).items.some((i) => i.code === "APP-LN-Y")).toBe(false);
});

test("fill missing dishes mid-week fills a released week from today on and leaves past days alone", async () => {
  await deliverOn(2, 4);
  await seedDayOne();
  await svc().fill(MONDAY, owner);
  await run("update menu_weeks set status = 'released'");
  await run("delete from menu_items");
  const wednesday = createMenuService(getDb(env), TEST_ORG, () => NOW + 2 * 86_400_000);
  expect(await wednesday.fillGaps(MONDAY, owner)).toMatchObject({ ok: true, added: expect.any(Number) });
  expect((await dayOf(TUESDAY)).items).toEqual([]);
  expect((await dayOf("2026-12-10")).items.length).toBeGreaterThan(0);
  expect(await svc("org_other").fillGaps(MONDAY, owner)).toEqual({ ok: false, code: "not_found" });
});

test("days that have gone are not listed as gaps, so a released week can clear its list", async () => {
  await deliverOn(2, 4);
  await seedDayOne();
  await svc().fill(MONDAY, owner);
  await run("update menu_weeks set status = 'released'");
  await run("delete from menu_items");
  const thursday = createMenuService(getDb(env), TEST_ORG, () => NOW + 3 * 86_400_000);
  expect([...new Set((await thursday.week(MONDAY)).missing.map((m) => m.date))]).toEqual(["2026-12-10"]);
  await thursday.fillGaps(MONDAY, owner);
  expect((await thursday.week(MONDAY)).missing).toEqual([]);
});

test("filling this week's menu from a plan touches only that plan's gaps", async () => {
  await deliverOn(2);
  await seedDayOne();
  await seedDish("D02-DN-N5", 2, "dinner", "N5", false);
  await svc().fill(MONDAY, owner);
  await run("delete from menu_items");
  const res = await svc().fillPlanWeek("vegetarian", owner);
  expect(res).toMatchObject({ ok: true, missing: [] });
  expect((await dayOf(TUESDAY)).items.length).toBeGreaterThan(0);
  expect((await dayOf(TUESDAY)).items.every((i) => i.veg)).toBe(true);
  expect(await svc("org_other").fillPlanWeek("vegetarian", owner)).toEqual({ ok: false, code: "not_found" });
});

test("staff add, default and remove items, after release too", async () => {
  await deliverOn(2);
  await seedDayOne();
  await seedDish("APP-AAAAAA", 0, "lunch", "", true);
  await svc().fill(MONDAY, owner);
  await svc().release(MONDAY, owner);
  const added = await dishId("APP-AAAAAA");

  expect(await svc().addItem({ date: TUESDAY, dishId: added }, owner)).toEqual({ ok: true });
  expect(await itemOf(TUESDAY, "APP-AAAAAA")).toMatchObject({ category: "lunch", position: 6, isDefault: false });
  expect(await svc().addItem({ date: TUESDAY, dishId: added }, owner)).toEqual({ ok: false, code: "duplicate" });
  // A day without delivery can still hold dishes.
  expect(await svc().addItem({ date: "2026-12-13", dishId: added }, owner)).toEqual({ ok: true });

  const { id } = await itemOf(TUESDAY, "APP-AAAAAA");
  expect(await svc().setDefault(id, owner)).toEqual({ ok: true });
  const lunch = (await dayOf(TUESDAY)).items.filter((i) => i.category === "lunch");
  expect(lunch.filter((i) => i.isDefault).map((i) => i.code)).toEqual(["APP-AAAAAA"]);
  // Other meals keep their default.
  expect((await itemOf(TUESDAY, "D01-DN-N1")).isDefault).toBe(true);

  expect(await svc().removeItem(id, owner)).toEqual({ ok: true });
  expect(await itemOf(TUESDAY, "APP-AAAAAA")).toBeUndefined();
  expect(await svc().removeItem(id, owner)).toEqual({ ok: false, code: "not_found" });
  expect(await svc().setDefault(id, owner)).toEqual({ ok: false, code: "not_found" });
  expect(await count("audit_log", "action = 'menu_item.add'")).toBe(2);
  expect(await count("audit_log", "action = 'menu_item.default'")).toBe(1);
  expect(await count("audit_log", "action = 'menu_item.remove'")).toBe(1);
});

test("add refuses a switched-off dish and a week that was never filled", async () => {
  await seedDayOne();
  const dish = await dishId("D01-LN-V1");
  expect(await svc().addItem({ date: TUESDAY, dishId: dish }, owner)).toEqual({ ok: false, code: "not_found" });
  await svc().fill(MONDAY, owner);
  await run("update dishes set active = 0 where code = 'D01-LN-V1'");
  expect(await svc().addItem({ date: "2026-12-13", dishId: dish }, owner)).toEqual({ ok: false, code: "invalid" });
  expect(await count("audit_log", "action = 'menu_item.add'")).toBe(0);
});

test("replace swaps the dish while keeping position and default", async () => {
  await deliverOn(2);
  await seedDayOne();
  await seedDish("APP-SWAP01", 0, "lunch", "", false);
  await svc().fill(MONDAY, owner);
  const current = await itemOf(TUESDAY, "D01-LN-N1");
  const swap = await dishId("APP-SWAP01");

  expect(replaceItemSchema.parse({ id: current.id, dishId: swap })).toEqual({ id: current.id, dishId: swap });
  expect(await svc().replaceItem(current.id, swap, owner)).toEqual({ ok: true });
  expect(await itemOf(TUESDAY, "D01-LN-N1")).toBeUndefined();
  expect(await itemOf(TUESDAY, "APP-SWAP01")).toMatchObject({ id: current.id, category: "lunch", position: current.position, isDefault: true });
  const audit = await first<{ data: string }>("select data from audit_log where action = 'menu_item.replace'");
  expect(JSON.parse(audit!.data)).toEqual({ weekStart: MONDAY, day: "tue", from: current.dishId, to: swap });
});

test("replace refuses another category, a retired dish, a dish already on that day, or an unknown item", async () => {
  await deliverOn(2);
  await seedDayOne();
  await seedDish("APP-RETIRED", 0, "lunch", "", true);
  await run("update dishes set active = 0 where code = 'APP-RETIRED'");
  await svc().fill(MONDAY, owner);
  const current = await itemOf(TUESDAY, "D01-LN-V1");

  expect(await svc().replaceItem(current.id, await dishId("D01-DN-N1"), owner)).toEqual({ ok: false, code: "invalid" });
  expect(await svc().replaceItem(current.id, await dishId("APP-RETIRED"), owner)).toEqual({ ok: false, code: "invalid" });
  expect(await svc().replaceItem(current.id, "dsh_missing", owner)).toEqual({ ok: false, code: "invalid" });
  expect(await svc().replaceItem(current.id, await dishId("D01-LN-V2"), owner)).toEqual({ ok: false, code: "duplicate" });
  expect(await svc().replaceItem("mni_missing", await dishId("D01-LN-V2"), owner)).toEqual({ ok: false, code: "not_found" });
  expect(await count("audit_log", "action = 'menu_item.replace'")).toBe(0);
});

test("the dishes of a category are the switched-on ones on some plan, with the plans that get them", async () => {
  await seedDayOne();
  await run("update dishes set active = 0 where code = 'D01-DN-V1'");
  await seedDish("D01-DN-V2", 1, "dinner", "V2", true, []);
  expect(await svc().dishes("dinner")).toMatchObject([{ code: "D01-DN-N1", veg: false, planKeys: ["balanced"] }]);
});

test("the day list gives each order its dish and grams, and a vegetarian order never gets meat", async () => {
  await deliverOn(2);
  await seedDayOne();
  // A link no screen allows: the vegetarian rule still holds when the meal is worked out.
  await link(await dishId("D01-LN-N1"), "vegetarian");
  await svc().fill(MONDAY, owner);
  await seedOrder("ord_v", "Vera", "vegetarian-medium-full");
  await seedOrder("ord_b", "Bilal", "balanced-large-full");
  await seedOrder("ord_x", "Xan", null);
  await seedOrder("ord_p", "Paused", "balanced-medium-full", TUESDAY, "paused");

  const draft = await svc().dayList(TUESDAY);
  expect(draft).toMatchObject({ date: TUESDAY, released: false, rows: [], totals: [] });
  expect(draft.warnings.map((w) => [w.customerName, w.reason])).toEqual([
    ["Bilal", "not_released"],
    ["Vera", "not_released"],
    ["Xan", "no_meal_size"],
  ]);

  expect(await svc().release(MONDAY, owner)).toEqual({ ok: true });
  const list = await svc().dayList(TUESDAY);
  expect(list.released).toBe(true);
  expect(list.rows.map((r) => [r.customerName, r.planKey, r.tier, r.sizeName, r.category, r.code, r.grams])).toEqual([
    ["Bilal", "balanced", "large", "Large", "lunch", "D01-LN-N1", 115],
    ["Bilal", "balanced", "large", "Large", "dinner", "D01-DN-N1", 115],
    ["Vera", "vegetarian", "medium", "Medium", "lunch", "D01-LN-V1", 100],
    ["Vera", "vegetarian", "medium", "Medium", "dinner", "D01-DN-V1", 100],
  ]);
  expect(list.warnings.map((w) => [w.customerName, w.reason])).toEqual([["Xan", "no_meal_size"]]);
  expect(list.totals.map((t) => [t.code, t.portions, t.grams])).toEqual([
    ["D01-LN-V1", 1, 100],
    ["D01-LN-N1", 1, 115],
    ["D01-DN-V1", 1, 100],
    ["D01-DN-N1", 1, 115],
  ]);

  await run("update dishes set active = 0 where code like 'D01-DN-V%'");
  const later = await svc().dayList(TUESDAY);
  expect(later.warnings.find((w) => w.customerName === "Vera")).toMatchObject({ reason: "no_dish", category: "dinner", categoryLabel: "Dinner" });
  expect(later.rows.filter((r) => r.customerName === "Vera").map((r) => r.category)).toEqual(["lunch"]);
});

test("the day list cooks only the picked meal times", async () => {
  await deliverOn(2);
  await seedDayOne();
  await svc().fill(MONDAY, owner);
  await seedOrder("ord_a", "Asha", "balanced-medium-full");
  await seedOrder("ord_b", "Bilal", "balanced-medium-full", TUESDAY, "scheduled", "breakfast,mid_morning,lunch,evening_snack,dinner");
  expect(await svc().release(MONDAY, owner)).toEqual({ ok: true });
  const categoriesOf = (list: DayList, name: string) => list.rows.filter((r) => r.customerName === name).map((r) => r.category);

  const list = await svc().dayList(TUESDAY);
  expect(categoriesOf(list, "Asha")).toEqual(["lunch", "dinner"]);
  expect(categoriesOf(list, "Bilal")).toEqual(["breakfast", "mid_morning", "lunch", "evening_snack", "dinner"]);
  expect(list.warnings).toEqual([]);

  await run("update dishes set active = 0 where category = 'breakfast'");
  expect((await svc().dayList(TUESDAY)).warnings.map((w) => [w.customerName, w.reason, w.category])).toEqual([["Bilal", "no_dish", "breakfast"]]);
});

test("each row carries the label: phone, saved address or typed address, notes and dietary needs", async () => {
  await deliverOn(2);
  await seedDayOne();
  await svc().fill(MONDAY, owner);
  await seedOrder("ord_a", "Asha", "balanced-medium-full");
  await seedOrder("ord_b", "Bilal", "balanced-medium-full");
  await run("update customers set phone = '0501112233', dietary = 'No nuts' where id = 'cus_ord_a'");
  await run(
    `insert into customer_addresses (id, created_at, updated_at, organization_id, customer_id, building, street, area, emirate, instructions) values ('cad_a', 1, 1, ?, 'cus_ord_a', 'Villa 9', 'Palm St', 'Jumeirah', 'Dubai', 'Blue gate')`,
    TEST_ORG,
  );
  await run("update orders set address_id = 'cad_a', notes = 'Ring twice' where id = 'ord_a'");
  await run("update orders set address_text = 'Flat 2, Marina' where id = 'ord_b'");
  await svc().release(MONDAY, owner);
  const list = await svc().dayList(TUESDAY);
  expect(list.rows.find((r) => r.orderId === "ord_a")).toMatchObject({
    phone: "0501112233", address: "Villa 9, Palm St (Blue gate)", area: "Jumeirah", emirate: "Dubai", notes: "Ring twice", dietary: "No nuts",
  });
  expect(list.rows.find((r) => r.orderId === "ord_b")).toMatchObject({ phone: null, address: "Flat 2, Marina", area: null, emirate: null });
});

test("a picked meal time the size has no item for is warned about, and the rest is cooked", async () => {
  await deliverOn(2);
  await seedDayOne();
  await svc().fill(MONDAY, owner);
  await seedOrder("ord_b", "Bilal", "balanced-medium-full", TUESDAY, "scheduled", "breakfast,lunch,dinner");
  expect(await svc().release(MONDAY, owner)).toEqual({ ok: true });
  await run("delete from meal_size_items where category = 'breakfast' and meal_size_id in (select id from meal_sizes where key = 'balanced-medium-full')");

  const list = await svc().dayList(TUESDAY);
  expect(list.warnings).toMatchObject([{ customerName: "Bilal", reason: "no_item", category: "breakfast", categoryLabel: "Breakfast" }]);
  expect(list.warnings).toHaveLength(1);
  expect(list.rows.map((r) => r.category)).toEqual(["lunch", "dinner"]);
});

test("menus and the day list never cross kitchens", async () => {
  await deliverOn(2);
  await seedDayOne();
  await svc().fill(MONDAY, owner);
  await seedOrder("ord_b", "Bilal", "balanced-medium-full");
  const other = svc(await insertOrg());
  const { id } = await itemOf(TUESDAY, "D01-LN-V1");
  const missing = { ok: false, code: "not_found" };
  expect(await other.week(MONDAY)).toMatchObject({ status: null });
  expect(await other.addItem({ date: TUESDAY, dishId: await dishId("D01-LN-V1") }, owner)).toEqual(missing);
  expect(await other.removeItem(id, owner)).toEqual(missing);
  expect(await other.replaceItem(id, await dishId("D01-LN-V2"), owner)).toEqual(missing);
  expect(await other.setDefault(id, owner)).toEqual(missing);
  expect(await other.release(MONDAY, owner)).toEqual(missing);
  expect(await other.dishes("lunch")).toEqual([]);
  expect(await other.dayList(TUESDAY)).toMatchObject({ rows: [], warnings: [] });
});

test("without the names permission the day list keeps meals and grams but names no customer and gives no address", () => {
  const who = {
    orderId: "o1", customerId: "c1", customerName: "Vera", phone: "0501112233", address: "Villa 9, Palm St", area: "Jumeirah", emirate: "Dubai",
    notes: "Leave at gate", dietary: "No nuts", planKey: "veg", planName: "Veg", tier: "medium", sizeName: "Medium", meals: "ld", deliverySlot: "06:00-09:00",
  };
  const list: DayList = {
    date: TUESDAY,
    released: true,
    rows: [{ ...who, category: "lunch", categoryLabel: "Lunch", dishId: "d1", code: "D1", dishName: "Dal", grams: 200 }],
    warnings: [{ ...who, reason: "no_dish", category: "dinner", categoryLabel: "Dinner" }],
    totals: [],
  };
  const hidden = withoutNames(list);
  expect(JSON.stringify(hidden)).not.toMatch(/Vera|c1|0501112233|Villa|Jumeirah|Dubai|gate|nuts/);
  expect(hidden.rows[0]).toMatchObject({ customerName: null, customerId: null, orderId: "o1", dishName: "Dal", grams: 200 });
  expect(hidden.warnings[0]).toMatchObject({ customerName: null, reason: "no_dish" });
});

test("the customer menu shows nothing until the week is released, then only their plan's dishes", async () => {
  await releasedForAsha();
  const menu = svc();
  const week = await menu.releasedWeek("cus_nobody");
  expect(week?.days.length).toBeGreaterThan(0);
  const all = week!.days.flatMap((d) => d.meals).flatMap((m) => m.dishes);
  expect(all.length).toBeGreaterThan(0);
  await env.DB.prepare("UPDATE menu_weeks SET status = 'draft'").run();
  expect(await menu.releasedWeek("cus_nobody")).toBeNull();
});

const shape = (items: { category: string; code: string; name: string; veg: boolean; isDefault: boolean }[]) =>
  items.map(({ category, code, name, veg, isDefault }) => ({ category, code, name, veg, isDefault }));
const calendarDay = (cal: Awaited<ReturnType<ReturnType<typeof svc>["calendar"]>>, weekIndex: number, date: string) => cal.weeks[weekIndex]!.days.find((d) => d.date === date)!;

test("the calendar covers several weeks in one go, with each date's cycle day and the weeks' status", async () => {
  await seedDayOne();
  await svc().fill(MONDAY, owner);
  const cal = await svc().calendar(undefined, 3);
  expect(cal).toMatchObject({ today: MONDAY, cycleStart: "2026-09-01", cycleDays: 14, todayCycleDay: 14 });
  expect(cal.categories.map((c) => c.key)).toContain("lunch");
  expect(cal.weeks.map((w) => [w.weekStart, w.status])).toEqual([
    [MONDAY, "draft"],
    ["2026-12-14", null],
    ["2026-12-21", null],
  ]);
  expect(cal.weeks[0]!.days.map((d) => [d.date, d.cycleDay, d.delivery])).toEqual([
    [MONDAY, 14, true],
    [TUESDAY, 1, true],
    ["2026-12-09", 2, true],
    ["2026-12-10", 3, true],
    ["2026-12-11", 4, true],
    ["2026-12-12", 5, true],
    ["2026-12-13", 6, false],
  ]);
  expect(cal.weeks[2]!.days[1]).toMatchObject({ date: "2026-12-22", cycleDay: 1 });
  expect(cal.weeks[1]!.days[1]).toMatchObject({ date: "2026-12-15", cycleDay: 8, items: [] });
  // The filled week is read from its rows, the unfilled one from the cycle: day 1 again on the 22nd.
  expect(calendarDay(cal, 2, "2026-12-22").items.length).toBeGreaterThan(0);
  expect(shape(calendarDay(cal, 2, "2026-12-22").items)).toEqual(shape(calendarDay(cal, 0, TUESDAY).items));
  expect(await svc().calendar("2026-12-14", 1)).toMatchObject({ weeks: [{ weekStart: "2026-12-14", status: null }] });
  expect(await count("menu_weeks")).toBe(1);
});

test("the preview from the cycle is exactly what fill creates, and not for days without delivery", async () => {
  await seedDayOne();
  await seedDish("D01-SU-V1", 6, "lunch", "V1", true);
  const before = await svc().calendar(MONDAY, 1);
  expect(before.weeks[0]!.status).toBeNull();
  const previewed = before.weeks[0]!.days.map((d) => shape(d.items));
  expect(previewed[1]!.length).toBe(11);
  // Day 6 falls on the Sunday, which has no delivery.
  expect(previewed[6]).toEqual([]);

  await svc().fill(MONDAY, owner);
  const filled = (await svc().calendar(MONDAY, 1)).weeks[0]!;
  expect(filled.status).toBe("draft");
  expect(filled.days.map((d) => shape(d.items))).toEqual(previewed);
  expect((await svc().week(MONDAY)).days.map((d) => shape(d.items))).toEqual(previewed);
});

test("the preview skips switched-off dishes and follows the cycle length", async () => {
  await seedDish("D07-LN-V1", 7, "lunch", "V1", true);
  await seedDish("D07-LN-V2", 7, "lunch", "V2", true);
  await run("update dishes set active = 0 where code = 'D07-LN-V2'");
  await run("update kitchen_settings set data = json_set(data, '$.menuCycleDays', 7)");
  const cal = await svc().calendar(MONDAY, 1);
  expect(calendarDay(cal, 0, MONDAY)).toMatchObject({ cycleDay: 7 });
  expect(calendarDay(cal, 0, MONDAY).items.map((i) => i.code)).toEqual(["D07-LN-V1"]);
  expect(cal).toMatchObject({ cycleDays: 7, todayCycleDay: 7 });
});

test("cycle days before the start date count backwards", async () => {
  await run("update kitchen_settings set data = json_set(data, '$.cycleStart', '2026-12-10')");
  const cal = await svc().calendar(MONDAY, 1);
  expect(cal.cycleStart).toBe("2026-12-10");
  expect(cal.weeks[0]!.days.map((d) => d.cycleDay)).toEqual([12, 13, 14, 1, 2, 3, 4]);
  expect(cal.todayCycleDay).toBe(12);
});

test("the calendar, previews included, never writes", async () => {
  await seedDayOne();
  const tables = ["menu_weeks", "menu_items", "audit_log"];
  const counts = () => Promise.all(tables.map((t) => count(t)));
  const before = await counts();
  const cal = await svc().calendar(MONDAY, 12);
  expect(cal.weeks).toHaveLength(12);
  expect(await counts()).toEqual(before);
});

test("the calendar asks for one week starting on a Monday, and ignores an old `weeks`", () => {
  expect(calendarSchema.parse(undefined)).toEqual({});
  expect(calendarSchema.parse({ from: MONDAY })).toEqual({ from: MONDAY });
  expect(calendarSchema.parse({ from: MONDAY, weeks: 12 })).toEqual({ from: MONDAY });
  expect(calendarSchema.parse({ weeks: 0 })).toEqual({});
  expect(() => calendarSchema.parse({ from: TUESDAY })).toThrow();
});

test("the week strip reads this week and the next five from the week rows alone", async () => {
  await deliverOn(2);
  await seedDayOne();
  await svc().fill("2026-12-14", owner);
  await svc().fill(MONDAY, owner);
  expect(await svc().release(MONDAY, owner)).toEqual({ ok: true });
  const strip = await svc().weekStatuses();
  expect(strip.map((w) => [w.weekStart, w.status])).toEqual([
    [MONDAY, "released"],
    ["2026-12-14", "draft"],
    ["2026-12-21", null],
    ["2026-12-28", null],
    ["2027-01-04", null],
    ["2027-01-11", null],
  ]);
  expect(await svc().weekStatuses(2)).toHaveLength(2);
  expect(await count("menu_weeks")).toBe(2);
});
