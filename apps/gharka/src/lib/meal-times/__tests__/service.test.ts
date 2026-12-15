import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, mealSizeStmts, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { createMealTimeService } from "../service";

const svc = (org = TEST_ORG) => createMealTimeService(getDb(env), org);
const owner = actorOf("usr_o", "Olive", "owner");
const row = async (key: string) => (await svc().list()).find((t) => t.key === key)!;
const edit = async (key: string, change: object = {}) => ({ ...(await row(key)), multiplier: 1, ...change });
const audits = async (action: string) => (await env.DB.prepare("select count(*) as n from audit_log where action = ?").bind(action).first<{ n: number }>())!.n;
const stored = async () => JSON.parse((await env.DB.prepare("select data from kitchen_settings").first<{ data: string }>())!.data) as Record<string, unknown>;
const seedSettings = (data: object) =>
  env.DB.prepare("insert into kitchen_settings (id, created_at, updated_at, organization_id, data) values ('kst_1', 0, 0, ?, ?)").bind(TEST_ORG, JSON.stringify(data)).run();
const seedDish = (cycle: number, active = 1) =>
  env.DB.prepare("insert into dishes (id, created_at, updated_at, organization_id, code, cycle_day, slot, option, name, veg, active) values (?, 0, 0, ?, ?, ?, 'LN', 'V1', 'x', 1, ?)")
    .bind(`dsh_${cycle}`, TEST_ORG, `C${cycle}`, cycle, active).run();

beforeAll(applyMigrations);

beforeEach(async () => {
  await env.DB.batch([...mealSizeStmts(0), ...["kitchen_settings", "audit_log", "dishes"].map((name) => env.DB.prepare(`delete from ${name}`)), env.DB.prepare("insert or ignore into users (id, name, email, status, created_at, updated_at) values ('usr_o', 'Olive', 'o@x.io', 'active', 1, 1)")]);
});

test("lists the kitchen's meal times in order, switched-off ones too", async () => {
  await env.DB.prepare("update meal_times set active = 0, price_multiplier = 120 where key = 'lunch'").run();
  const times = await svc().list();
  expect(times.map((t) => t.key)).toEqual(["breakfast", "mid_morning", "lunch", "evening_snack", "dinner"]);
  expect(times[2]).toEqual({ id: "mtm_lunch", key: "lunch", label: "Lunch", icon: null, main: true, sortOrder: 2, active: false, multiplier: 120 });
});

test("the fixed daily cost is packaging, delivery and labour in fils; missing is 0", async () => {
  expect(await svc().fixedFils()).toBe(0);
  await env.DB.prepare("insert into kitchen_settings (id, created_at, updated_at, organization_id, data) values ('kst_1', 0, 0, ?, ?)")
    .bind(TEST_ORG, JSON.stringify({ packagingPerDay: 5.5, deliveryPerDay: 10, wastePct: 0.05 })).run();
  expect(await svc().fixedFils()).toBe(1550);
});

test("a meal time save stores the multiplier x100 and audits it", async () => {
  expect(await svc().update(await edit("lunch", { label: "Midday", icon: "sun", sortOrder: 7, multiplier: 1.2 }), owner)).toEqual({ ok: true });
  expect(await row("lunch")).toEqual({ id: "mtm_lunch", key: "lunch", label: "Midday", icon: "sun", main: true, sortOrder: 7, active: true, multiplier: 120 });
  expect(await audits("meal_time.update")).toBe(1);
});

test("one active main meal time always remains", async () => {
  expect(await svc().update(await edit("lunch", { main: false }), owner)).toEqual({ ok: true });
  expect(await svc().update(await edit("dinner", { main: false }), owner)).toEqual({ ok: false, code: "invalid" });
  expect(await svc().update(await edit("dinner", { active: false }), owner)).toEqual({ ok: false, code: "invalid" });
  expect(await row("dinner")).toMatchObject({ main: true, active: true });
  expect(await audits("meal_time.update")).toBe(1);
});

test("a meal time save refuses a bad multiplier and another kitchen's row", async () => {
  expect(await svc().update(await edit("lunch", { multiplier: 0.09 }), owner)).toEqual({ ok: false, code: "invalid" });
  expect(await svc().update(await edit("lunch", { multiplier: 5.01 }), owner)).toEqual({ ok: false, code: "invalid" });
  expect(await svc("org_other").update(await edit("lunch"), owner)).toEqual({ ok: false, code: "not_found" });
  expect(await audits("meal_time.update")).toBe(0);
});

test("a new meal time gets its own key from the name, and eight is the most", async () => {
  const input = { label: "Late night", icon: null, sortOrder: 5, active: true, main: false, multiplier: 1.5 };
  expect(await svc().create(input, owner)).toEqual({ ok: true });
  expect(await row("late_night")).toMatchObject({ label: "Late night", multiplier: 150, sortOrder: 5, main: false });
  expect(await svc().create(input, owner)).toEqual({ ok: true });
  expect(await row("late_night_2")).toMatchObject({ label: "Late night" });
  expect(await svc().create(input, owner)).toEqual({ ok: true });
  expect(await svc().create(input, owner)).toEqual({ ok: false, code: "invalid" });
  expect(await svc().list()).toHaveLength(8);
  expect(await audits("meal_time.create")).toBe(3);
});

test("saving the daily costs keeps the other settings and creates a missing row", async () => {
  const costs = { packagingPerDay: 1.5, deliveryPerDay: 2, labourPerDay: 0 };
  expect(await svc().saveCosts(costs, owner)).toEqual({ ok: true });
  expect(await stored()).toEqual(costs);
  await env.DB.prepare("update kitchen_settings set data = ?").bind(JSON.stringify({ wastePct: 0.05 })).run();
  expect(await svc().saveCosts(costs, owner)).toEqual({ ok: true });
  expect(await stored()).toEqual({ wastePct: 0.05, ...costs });
  expect(await svc().fixedFils()).toBe(350);
  expect(await svc().saveCosts({ ...costs, labourPerDay: 1000.01 }, owner)).toEqual({ ok: false, code: "invalid" });
  expect(await audits("kitchen.costs")).toBe(2);
});

test("the settings read gives costs, the cycle and the longest cycle the dishes allow", async () => {
  expect(await svc().settings()).toEqual({ packagingPerDay: 0, deliveryPerDay: 0, labourPerDay: 0, cycleStart: "2026-09-01", menuCycleDays: 14, maxCycleDays: 0, minMeals: 2, minMain: 1, activeTimes: 5, activeMain: 2 });
});

test("the menu cycle length stops at the highest cycle day of an active dish", async () => {
  await seedSettings({ wastePct: 0.05 });
  await seedDish(14);
  await seedDish(20, 0);
  expect(await svc().saveMenuCycle({ cycleStart: "2026-09-01", menuCycleDays: 15 }, owner)).toEqual({ ok: false, code: "invalid" });
  expect(await svc().saveMenuCycle({ cycleStart: "2026-09-01", menuCycleDays: 0 }, owner)).toEqual({ ok: false, code: "invalid" });
  expect(await svc().saveMenuCycle({ cycleStart: "2026-02-30", menuCycleDays: 7 }, owner)).toEqual({ ok: false, code: "invalid" });
  expect(await audits("kitchen.menu_cycle")).toBe(0);
  expect(await svc().saveMenuCycle({ cycleStart: "2026-10-01", menuCycleDays: 7 }, owner)).toEqual({ ok: true });
  expect(await stored()).toEqual({ wastePct: 0.05, cycleStart: "2026-10-01", menuCycleDays: 7 });
  expect(await svc().settings()).toMatchObject({ cycleStart: "2026-10-01", menuCycleDays: 7, maxCycleDays: 14 });
  expect(await audits("kitchen.menu_cycle")).toBe(1);
});

test("the meal-pick minimums default to 2 meals and 1 main, and save next to the other settings", async () => {
  expect(await svc().pickRule()).toEqual({ minMeals: 2, minMain: 1 });
  await seedSettings({ wastePct: 0.05 });
  expect(await svc().savePickRule({ minMeals: 3, minMain: 2 }, owner)).toEqual({ ok: true });
  expect(await stored()).toEqual({ wastePct: 0.05, minMeals: 3, minMain: 2 });
  expect(await svc().pickRule()).toEqual({ minMeals: 3, minMain: 2 });
  expect(await svc().settings()).toMatchObject({ minMeals: 3, minMain: 2, activeTimes: 5, activeMain: 2 });
  expect(await audits("kitchen.pick_rule")).toBe(1);
});

test("a stored minimum that is not a whole number reads as the default, and 0 main meals is allowed", async () => {
  await seedSettings({ minMeals: 0, minMain: 1.5 });
  expect(await svc().pickRule()).toEqual({ minMeals: 2, minMain: 1 });
  await env.DB.prepare("update kitchen_settings set data = ?").bind(JSON.stringify({ minMeals: 1, minMain: 0 })).run();
  expect(await svc().pickRule()).toEqual({ minMeals: 1, minMain: 0 });
  expect(await svc().savePickRule({ minMeals: 2, minMain: 0 }, owner)).toEqual({ ok: true });
  expect(await svc().pickRule()).toEqual({ minMeals: 2, minMain: 0 });
});

test("an impossible meal-pick rule is refused and nothing is saved", async () => {
  const bad = [
    { minMeals: 0, minMain: 1 },
    { minMeals: 2.5, minMain: 1 },
    { minMeals: 2, minMain: 3 }, // more main meals than meals
    { minMeals: 6, minMain: 1 }, // 5 active meal times
    { minMeals: 4, minMain: 3 }, // 2 active main meal times
  ];
  for (const rule of bad) expect(await svc().savePickRule(rule, owner), JSON.stringify(rule)).toEqual({ ok: false, code: "invalid" });
  await env.DB.prepare("update meal_times set active = 0 where key in ('breakfast', 'mid_morning')").run();
  expect(await svc().savePickRule({ minMeals: 4, minMain: 1 }, owner)).toEqual({ ok: false, code: "invalid" });
  expect(await svc().savePickRule({ minMeals: 3, minMain: 1 }, owner)).toEqual({ ok: true });
  expect(await audits("kitchen.pick_rule")).toBe(1);
});

test("a meal time cannot be switched off or lose its main flag if the saved minimums need it", async () => {
  expect(await svc().savePickRule({ minMeals: 5, minMain: 2 }, owner)).toEqual({ ok: true });
  expect(await svc().update(await edit("breakfast", { active: false }), owner)).toEqual({ ok: false, code: "invalid" });
  expect(await svc().update(await edit("lunch", { main: false }), owner)).toEqual({ ok: false, code: "invalid" });
  expect(await svc().update(await edit("breakfast", { label: "Early" }), owner)).toEqual({ ok: true });
  expect(await svc().savePickRule({ minMeals: 4, minMain: 1 }, owner)).toEqual({ ok: true });
  expect(await svc().update(await edit("breakfast", { active: false }), owner)).toEqual({ ok: true });
  expect(await svc().update(await edit("mid_morning", { active: false }), owner)).toEqual({ ok: false, code: "invalid" });
  expect(await row("mid_morning")).toMatchObject({ active: true });
});
