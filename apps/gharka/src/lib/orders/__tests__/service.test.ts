import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, ALL_MEALS, insertOrg, mealSizeStmts, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { createOwnerService } from "../../owners/service";
import { createSettingsService } from "../../settings/service";
import { createOrderService } from "../service";

// Tue 8 Dec 2026, 10:00 in Dubai: the earliest start is Wed 9 Dec.
const NOW = Date.parse("2026-12-08T06:00:00Z");
const owner = actorOf("usr_o", "Olive", "owner");
const svc = (now = NOW, org = TEST_ORG) => createOrderService(getDb(env), org, () => now);
const base = { customerId: "cus_a", mealSizeId: "msz_full", meals: ALL_MEALS, days: 6, startDate: "2026-12-09" };

beforeAll(applyMigrations);

beforeEach(async () => {
  await env.DB.batch([
    ...mealSizeStmts(NOW),
    env.DB.prepare("delete from customer_addresses"),
    env.DB.prepare("delete from customers"),
    env.DB.prepare("delete from discounts"),
    env.DB.prepare("delete from kitchen_settings"),
    env.DB.prepare("delete from app_settings"),
    env.DB.prepare("delete from users"),
    env.DB.prepare("insert into users (id, name, email, status, created_at, updated_at) values ('usr_o', 'Olive', 'o@x.io', 'active', ?, ?)").bind(NOW, NOW),
    env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name, phone) values ('cus_a', ?, ?, ?, 'Asha', '0501234567')").bind(NOW, NOW, TEST_ORG),
    env.DB.prepare(`insert into customer_addresses (id, created_at, updated_at, organization_id, customer_id, building, area, is_default)
      values ('cad_a', ?, ?, ?, 'cus_a', 'Villa 12', 'Al Barsha', 1)`).bind(NOW, NOW, TEST_ORG),
  ]);
});

const create = async (over = {}) => {
  const res = await svc().create({ ...base, ...over }, owner);
  if (!res.ok) throw new Error(res.code);
  return res.id;
};

test("the server prices the order and writes Monday-to-Saturday deliveries", async () => {
  const o = await svc().get(await create());
  expect(o?.totalAed).toBe(540);
  expect(o?.deliveries.map((d) => d.date)).toEqual(["2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-14", "2026-12-15"]);
  expect(o?.addressText).toBe("Villa 12, Al Barsha, Dubai");
  expect(o?.activity.map((a) => a.type)).toEqual(["created"]);
});

test("an order cannot start before the next cut-off allows, or on a Sunday", async () => {
  expect(await svc().create({ ...base, startDate: "2026-12-08" }, owner)).toEqual({ ok: false, code: "start_too_soon" });
  expect(await svc().create({ ...base, startDate: "2026-12-13" }, owner)).toEqual({ ok: false, code: "invalid" });
});

test("a customer has one running plan at a time", async () => {
  await create();
  expect(await svc().create({ ...base, startDate: "2026-12-12" }, owner)).toEqual({ ok: false, code: "overlap" });
  expect((await svc().create({ ...base, startDate: "2026-12-16" }, owner)).ok).toBe(true);
});

test("pausing a day adds it after the last delivery; resuming takes it back", async () => {
  const id = await create();
  expect(await svc().pauseDay(id, "2026-12-10", owner)).toEqual({ ok: true, id });
  let o = await svc().get(id);
  expect(o?.deliveries.filter((d) => d.status === "scheduled").map((d) => d.date).at(-1)).toBe("2026-12-16");
  expect(o?.remaining).toBe(6);
  await svc().resumeDay(id, "2026-12-10", owner);
  o = await svc().get(id);
  expect(o?.deliveries.map((d) => [d.date, d.status]).at(-1)).toEqual(["2026-12-15", "scheduled"]);
});

test("a day past its cut-off cannot be paused", async () => {
  const id = await create();
  // 9 PM Dubai on Tue 8 Dec closes Wed 9 Dec.
  expect(await svc(Date.parse("2026-12-08T17:00:00Z")).pauseDay(id, "2026-12-09", owner)).toEqual({ ok: false, code: "too_late" });
});

test("cancel keeps days already past their cut-off and frees the customer", async () => {
  const id = await create();
  const later = svc(Date.parse("2026-12-09T18:00:00Z"));
  expect(await later.cancel(id, owner)).toEqual({ ok: true, id });
  const o = await later.get(id);
  expect(o?.deliveries.filter((d) => d.status === "scheduled").map((d) => d.date)).toEqual(["2026-12-09", "2026-12-10"]);
  expect(await later.cancel(id, owner)).toEqual({ ok: false, code: "not_found" });
});

test("orders never cross kitchens", async () => {
  const id = await create();
  expect(await svc(NOW, "org_other").get(id)).toBeNull();
  expect(await svc(NOW, "org_other").cancel(id, owner)).toEqual({ ok: false, code: "not_found" });
  expect((await svc(NOW, "org_other").create(base, owner)).ok).toBe(false);
});

test("tabs split running, upcoming and ended orders", async () => {
  await create();
  expect(await svc().counts()).toMatchObject({ active: 0, upcoming: 1, all: 1 });
  expect(await svc(Date.parse("2026-12-10T06:00:00Z")).counts()).toMatchObject({ active: 1, upcoming: 0 });
  expect(await svc(Date.parse("2026-12-20T06:00:00Z")).counts()).toMatchObject({ ended: 1 });
});

test("the best active duration discount is priced on the server and kept on the order", async () => {
  await env.DB.batch([
    env.DB.prepare("insert into discounts (id, created_at, updated_at, organization_id, label, min_days, pct) values ('dsc_m', ?, ?, ?, 'Month', 26, 1000)").bind(NOW, NOW, TEST_ORG),
    env.DB.prepare("insert into discounts (id, created_at, updated_at, organization_id, label, min_days, pct, active) values ('dsc_off', ?, ?, ?, 'Old', 6, 5000, 0)").bind(NOW, NOW, TEST_ORG),
  ]);
  expect((await svc().get(await create()))?.totalAed).toBe(540);
  const month = await svc().get(await create({ days: 26, startDate: "2026-12-21" }));
  expect(month).toMatchObject({ totalAed: 2106, discountAed: 234, discountPct: 1000 });
});

test("a new order takes the owner the rule picks, and the creator keeps it without one", async () => {
  await env.DB.batch([
    env.DB.prepare("delete from owner_rules"),
    env.DB.prepare("insert into users (id, name, email, status, password_set, created_at, updated_at) values ('usr_a', 'Asif', 'a@x.io', 'active', 1, ?, ?)").bind(NOW, NOW),
    env.DB.prepare("insert into members (id, organization_id, user_id, role, created_at) values ('mem_a', ?, 'usr_a', 'member', ?)").bind(TEST_ORG, NOW),
  ]);
  expect((await svc().get(await create()))?.ownerName).toBe("Olive");
  await createOwnerService(getDb(env), TEST_ORG, () => NOW).save({ scope: "order", strategy: "round_robin", members: [{ userId: "usr_a", weight: 1 }] }, owner);
  expect((await svc().get(await create({ startDate: "2026-12-16" })))?.ownerName).toBe("Asif");
});

test("an order takes plan and tier from its meal size, and keeps the size", async () => {
  const id = await create();
  expect(await svc().get(id)).toMatchObject({ pricePerDayAed: 90, totalAed: 540, planKey: "balanced", tier: "medium" });
  expect(await env.DB.prepare("select meal_size_id from orders where id = ?").bind(id).first()).toEqual({ meal_size_id: "msz_full" });
});

test("an inactive, unknown or other kitchen's meal size is refused", async () => {
  const other = await insertOrg();
  await env.DB.batch([
    env.DB.prepare(`insert into plans (id, created_at, updated_at, organization_id, key, name, kcal_s, kcal_m, kcal_l, price_s, price_m, price_l)
      values ('pln_o', ?, ?, ?, 'balanced', 'Balanced', 1, 1, 1, 100, 100, 100)`).bind(NOW, NOW, other),
    env.DB.prepare(`insert into meal_sizes (id, created_at, updated_at, organization_id, key, name, plan_id, tier, kcal_min, kcal_max, base_price, composition_key)
      values ('msz_other', ?, ?, ?, 'x', 'X', 'pln_o', 'medium', 0, 0, 100, 'full')`).bind(NOW, NOW, other),
  ]);
  for (const mealSizeId of ["msz_off", "msz_other", "msz_none"]) {
    expect(await svc().create({ ...base, mealSizeId }, owner), mealSizeId).toEqual({ ok: false, code: "invalid" });
    expect(await svc().quote(mealSizeId, 6, undefined, ALL_MEALS), mealSizeId).toBeNull();
  }
});

test("the new-order form is offered the active meal sizes of active plans", async () => {
  expect(await svc().mealSizes()).toMatchObject([
    { id: "msz_full", planKey: "balanced", planName: "Balanced", tier: "medium", sizeName: "Medium", scale: 100, meals: "full", name: "Balanced Medium, Full day", priceAed: 90 },
  ]);
  await env.DB.prepare("update plans set active = 0").run();
  expect(await svc().mealSizes()).toEqual([]);
  expect(await svc().quote("msz_full", 6, undefined, ALL_MEALS)).toBeNull();
});

const frequency = (id: string, days: string[]) =>
  env.DB.prepare("insert into delivery_frequencies (id, created_at, updated_at, organization_id, key, name, days_per_week, weekdays) values (?, 0, 0, ?, ?, ?, ?, ?)")
    .bind(id, TEST_ORG, id, id, days.length, JSON.stringify(days))
    .run();

test("with a frequency, deliveries and the make-up day follow its weekdays", async () => {
  await env.DB.prepare("delete from delivery_frequencies").run();
  await frequency("frq_mwf", ["mon", "wed", "fri"]);
  const id = await create({ frequencyId: "frq_mwf", days: 3 });
  let o = await svc().get(id);
  expect(o?.deliveryWeekdays).toEqual(["mon", "wed", "fri"]);
  expect(o?.deliveries.map((d) => d.date)).toEqual(["2026-12-09", "2026-12-11", "2026-12-14"]);
  await svc().pauseDay(id, "2026-12-11", owner);
  o = await svc().get(id);
  expect(o?.deliveries.filter((d) => d.status === "scheduled").map((d) => d.date).at(-1)).toBe("2026-12-16");
  await env.DB.prepare("delete from delivery_frequencies").run();
});

test("a frequency is required once one is active, and the start must be one of its days", async () => {
  await env.DB.prepare("delete from delivery_frequencies").run();
  await frequency("frq_tts", ["tue", "thu", "sat"]);
  expect(await svc().create(base, owner)).toEqual({ ok: false, code: "invalid" });
  // 9 Dec is a Wednesday.
  expect(await svc().create({ ...base, frequencyId: "frq_tts" }, owner)).toEqual({ ok: false, code: "invalid" });
  expect((await svc().create({ ...base, frequencyId: "frq_tts", startDate: "2026-12-10" }, owner)).ok).toBe(true);
  await env.DB.prepare("delete from delivery_frequencies").run();
});

test("an order sold before frequencies still pauses onto the kitchen's own days", async () => {
  await env.DB.prepare("delete from delivery_frequencies").run();
  const id = await create();
  await frequency("frq_mwf", ["mon", "wed", "fri"]);
  await svc().pauseDay(id, "2026-12-10", owner);
  // Last of the six was Tue 15th; Mon-Sat gives Wed 16th, then pausing again gives Thu 17th (not Fri).
  await svc().pauseDay(id, "2026-12-11", owner);
  expect((await svc().get(id))?.deliveries.filter((d) => d.status === "scheduled").map((d) => d.date).slice(-2)).toEqual(["2026-12-16", "2026-12-17"]);
  await env.DB.prepare("delete from delivery_frequencies").run();
});

test("a make-up day skips the days the customer's next order already delivers", async () => {
  const first = await create();
  await create({ startDate: "2026-12-16", days: 3 });
  expect(await svc().pauseDay(first, "2026-12-10", owner)).toEqual({ ok: true, id: first });
  const o = await svc().get(first);
  // The next order runs Wed 16 to Fri 18 Dec.
  expect(o?.deliveries.filter((d) => d.status === "scheduled").map((d) => d.date).at(-1)).toBe("2026-12-19");
});

test("a paused day another order has since taken cannot be resumed", async () => {
  const first = await create({ days: 3 });
  await svc().pauseDay(first, "2026-12-09", owner);
  await create({ days: 1 });
  expect(await svc().resumeDay(first, "2026-12-09", owner)).toEqual({ ok: false, code: "overlap" });
});

test("a size sells every valid pick of its meal times, priced by share", async () => {
  const [size] = await svc().mealSizes();
  expect(size.times.map((t) => t.key)).toEqual(["breakfast", "mid_morning", "lunch", "evening_snack", "dinner"]);
  expect(size.priceAed).toBe(90);
  expect(size.prices["lunch,dinner"]).toBe(45);
  expect(size.prices["breakfast,lunch,dinner"]).toBe(68);
  expect(size.prices["breakfast,mid_morning"]).toBeUndefined();
});

test("an order stores the picked meal times in their own order and costs the pick", async () => {
  const id = await create({ meals: ["dinner", "lunch"] });
  expect(await svc().get(id)).toMatchObject({ meals: "lunch,dinner", mealsLabel: "Lunch, Dinner", pricePerDayAed: 45, totalAed: 270 });
  expect((await svc().list({ tab: "all", page: 1 })).rows[0].mealsLabel).toBe("Lunch, Dinner");
});

test("a pick of every meal time costs the size's own price", async () => {
  expect(await svc().get(await create())).toMatchObject({
    meals: "breakfast,mid_morning,lunch,evening_snack,dinner",
    mealsLabel: "Breakfast, Mid-morning, Lunch, Evening snack, Dinner",
    pricePerDayAed: 90,
  });
});

test("a meal time the kitchen no longer has reads as its stored key", async () => {
  const id = await create();
  await env.DB.prepare("update orders set meals = 'ld' where id = ?").bind(id).run();
  expect((await svc().get(id))?.mealsLabel).toBe("ld");
});

test("a pick the size cannot sell is refused", async () => {
  expect(await svc().create({ ...base, meals: ["lunch"] }, owner)).toEqual({ ok: false, code: "invalid" });
  expect(await svc().create({ ...base, meals: ["lunch", "lunch"] }, owner)).toEqual({ ok: false, code: "invalid" });
  expect(await svc().create({ ...base, meals: [] }, owner)).toEqual({ ok: false, code: "invalid" });
  await env.DB.prepare("update meal_times set active = 0 where key = 'lunch'").run();
  expect(await svc().create({ ...base, meals: ["lunch", "dinner"] }, owner)).toEqual({ ok: false, code: "invalid" });
});

test("a size whose items have no meal time is not sold", async () => {
  await env.DB.prepare("update meal_size_items set meal_time_id = null").run();
  expect(await svc().mealSizes()).toEqual([]);
});

test("the fixed daily cost does not scale with the pick", async () => {
  await env.DB.prepare("insert into kitchen_settings (id, created_at, updated_at, organization_id, data) values ('kst_1', ?, ?, ?, ?)")
    .bind(NOW, NOW, TEST_ORG, JSON.stringify({ packagingPerDay: 5, deliveryPerDay: 10, labourPerDay: 5 })).run();
  expect((await svc().mealSizes())[0].prices).toMatchObject({ "lunch,dinner": 55, "breakfast,lunch,dinner": 73 });
});

test("plan and payment filters narrow rows and pages, and a page past the end shows the last", async () => {
  const seed = (org: string, customer: string, count: number) =>
    env.DB.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${count})
      INSERT INTO orders (id, created_at, updated_at, organization_id, customer_id, plan_key, tier, days, start_date, price_per_day, total)
      SELECT '${customer}_' || i, i, i, '${org}', '${customer}', 'balanced', 'M', 6, '2026-12-09', 9000, 54000 FROM n`);
  await env.DB.batch([
    env.DB.prepare("insert or ignore into organizations (id, name, slug, created_at) values ('org_c2', 'C2', 'c2', ?)").bind(NOW),
    env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name) values ('cus_c2', 1, 1, 'org_c2', 'Other')"),
    seed(TEST_ORG, "cus_a", 26),
    seed("org_c2", "cus_c2", 30),
    env.DB.prepare("update orders set plan_key = 'old' where id = 'cus_a_3'"),
    env.DB.prepare("update orders set payment_status = 'paid' where id = 'cus_a_4'"),
  ]);
  expect(await svc().list({ tab: "all", page: 9 })).toMatchObject({ page: 2, pages: 2, rows: [{ id: "cus_a_1" }] });
  expect(await svc().list({ tab: "all", plan: "old", page: 9 })).toMatchObject({ page: 1, pages: 1, rows: [{ id: "cus_a_3" }] });
  expect(await svc().list({ tab: "all", payment: "paid", page: 1 })).toMatchObject({ pages: 1, rows: [{ id: "cus_a_4" }] });
  expect((await svc().planOptions()).map((p) => p.key)).toEqual(["balanced"]);
});

test("an order keeps the VAT rate it was sold at, and VAT never changes its total", async () => {
  const before = await create();
  const plain = (await svc().get(before))!;
  expect(plain.vatBps).toBe(0);
  await createSettingsService(getDb(env), TEST_ORG, () => NOW).saveVat(500, owner);
  await svc().cancel(before, owner);
  const after = (await svc().get(await create()))!;
  expect(after).toMatchObject({ vatBps: 500, totalAed: plain.totalAed });
});

test("an order shows its size's current name", async () => {
  const id = await create();
  await env.DB.prepare("update portion_sizes set name = 'Regular' where key = 'medium'").run();
  expect((await svc().get(id))?.sizeName).toBe("Regular");
  expect((await svc().list({ tab: "all", page: 1 })).rows[0]?.sizeName).toBe("Regular");
});
