import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, ALL_MEALS, insertOrg, mealSizeStmts, TEST_ORG, days, dayPick } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { createOwnerService } from "../../owners/service";
import { createSettingsService } from "../../settings/service";
import { createPaymentService } from "../../payments/service";
import { startPaid } from "../../payments/settle";
import { createOrderService } from "../service";

// Tue 8 Dec 2026, 10:00 in Dubai: the earliest start is Wed 9 Dec.
const NOW = Date.parse("2026-12-08T06:00:00Z");
const owner = actorOf("usr_o", "Olive", "owner");
const svc = (now = NOW, org = TEST_ORG) => createOrderService(getDb(env), org, () => now);
const base = { customerId: "cus_a", mealSizeId: "msz_full", meals: ALL_MEALS, ...days(6), startDate: "2026-12-09" };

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

test("an order carries the customer's other plans, marked when bought after it, and the pause limits", async () => {
  const first = await create();
  const second = (await svc(NOW + 1000).create({ ...base, startDate: "2026-12-21" }, owner)) as { id: string };
  const got = await svc().get(first);
  expect(got?.others).toEqual([expect.objectContaining({ id: second.id, startDate: "2026-12-21", days: 6, status: "active", paymentStatus: "unpaid", later: true })]);
  expect((await svc().get(second.id))?.others).toEqual([expect.objectContaining({ id: first, later: false })]);
  expect(got?.pauseLimits).toEqual({ maxPauses: null, maxPauseDays: null, maxPauseStretch: null });
});

test("an order lists what its meal size holds, and its inquiry only for a viewer who may read inquiries", async () => {
  const id = await create();
  await env.DB.prepare("insert into inquiries (id, created_at, updated_at, organization_id, name, phone, source, stage, owner_id, order_id) values ('inq_a', ?, ?, ?, 'Asha', '0501234567', 'phone', 'converted', 'usr_o', ?)").bind(NOW, NOW, TEST_ORG, id).run();
  const got = await svc().get(id, false, true);
  expect(got?.items.length).toBeGreaterThan(0);
  expect(got?.items[0]).toEqual({ name: expect.any(String), count: expect.any(Number) });
  expect(got?.inquiry).toEqual({ id: "inq_a", name: "Asha", stage: "converted", ownerName: "Olive", followUpAt: null });
  expect((await svc().get(id))?.inquiry).toBeNull();
});

test("activity is searched by its words and by who did it, and a wildcard is taken literally", async () => {
  const id = await create();
  await svc().setNotes(id, "gate code", owner);
  const types = async (q: string) => (await svc().activityPage(id, { q })).rows.map((r) => r.type);
  expect(await types("notes")).toEqual(["notes_changed"]);
  expect((await types("olive")).length).toBe(2);
  expect(await types("%")).toEqual([]);
  expect(await types("nothing-like-this")).toEqual([]);
});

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

test("a pay-first order made by staff books nothing until it is paid in full, then starts on the next open day", async () => {
  const id = await create({ payBy: "prepaid" });
  const later = Date.parse("2026-12-21T06:00:00Z");
  const pay = async (amountAed: number) => {
    await createPaymentService(getDb(env), TEST_ORG, () => later).record({ orderId: id, method: "cash", amountAed } as never, owner);
    await startPaid(getDb(env), TEST_ORG, id, owner, () => later);
    return (await svc(later).get(id))!;
  };
  expect(await svc().get(id)).toMatchObject({ status: "pending", awaitsPayment: true, deliveries: [] });
  expect(await svc().start(id, owner)).toEqual({ ok: false, code: "awaits_payment" });
  expect(await pay(40)).toMatchObject({ status: "pending", awaitsPayment: true, deliveries: [] });
  const paid = await pay(500);
  expect(paid).toMatchObject({ status: "active", paymentStatus: "paid", awaitsPayment: false });
  expect(paid.deliveries).toHaveLength(6);
  expect(paid.deliveries[0].date > "2026-12-21").toBe(true);
});

test("an order from before the choice was saved can still be approved", async () => {
  const id = await create({ payBy: "prepaid" });
  await env.DB.prepare("update orders set pay_by = null where id = ?").bind(id).run();
  expect(await svc().start(id, owner)).toMatchObject({ ok: true });
});

test("a customer can run two plans on the same days", async () => {
  await create();
  expect((await svc().create({ ...base, startDate: "2026-12-12" }, owner)).ok).toBe(true);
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

test("a day can be moved up to the move window past the last delivery: 30 days to start, then what staff set", async () => {
  const id = await create(); // last delivery Tue 15 Dec
  expect((await svc().moveTargets(id)).at(-1)).toBe("2027-01-14");
  await createSettingsService(getDb(env), TEST_ORG, () => NOW).saveMoveWindow(10, owner);
  expect((await svc().moveTargets(id)).at(-1)).toBe("2026-12-25");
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

test("the active order period discount is priced on the server and kept on the order", async () => {
  await env.DB.batch([
    env.DB.prepare("insert into discounts (id, created_at, updated_at, organization_id, label, kind, target_id, min_days, pct) values ('dsc_m', ?, ?, ?, 'Daily', 'delivery', 'dur_day', 0, 1000)").bind(NOW, NOW, TEST_ORG),
    env.DB.prepare("insert into discounts (id, created_at, updated_at, organization_id, label, kind, target_id, min_days, pct, active) values ('dsc_off', ?, ?, ?, 'Old', 'delivery', 'dur_day', 0, 5000, 0)").bind(NOW, NOW, TEST_ORG),
  ]);
  expect((await svc().get(await create()))?.totalAed).toBe(486);
  const month = await svc().get(await create({ ...days(26), startDate: "2026-12-21" }));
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
    env.DB.prepare(`insert into plans (id, created_at, updated_at, organization_id, key, name)
      values ('pln_o', ?, ?, ?, 'balanced', 'Balanced')`).bind(NOW, NOW, other),
    env.DB.prepare(`insert into meal_sizes (id, created_at, updated_at, organization_id, key, name, plan_id, tier, base_price, composition_key)
      values ('msz_other', ?, ?, ?, 'x', 'X', 'pln_o', 'medium', 100, 'full')`).bind(NOW, NOW, other),
  ]);
  for (const mealSizeId of ["msz_off", "msz_other", "msz_none"]) {
    expect(await svc().create({ ...base, mealSizeId }, owner), mealSizeId).toEqual({ ok: false, code: "invalid" });
    expect(await svc().quote(mealSizeId, dayPick(6), ALL_MEALS), mealSizeId).toBeNull();
  }
});

test("the new-order form is offered the active meal sizes of active plans", async () => {
  expect(await svc().mealSizes()).toMatchObject([
    { id: "msz_full", planKey: "balanced", planName: "Balanced", tier: "medium", sizeName: "Medium", scale: 100, meals: "full", name: "Balanced Medium, Full day", priceAed: 90 },
  ]);
  await env.DB.prepare("update plans set active = 0").run();
  expect(await svc().mealSizes()).toEqual([]);
  expect(await svc().quote("msz_full", dayPick(6), ALL_MEALS)).toBeNull();
});

const MON_FRI = ["mon", "tue", "wed", "thu", "fri"];
const ALL_WEEK = [...MON_FRI, "sat", "sun"];
const period = (id: string, label: string, length: number, unit: string, sets: string[][], max: number, active = 1) =>
  env.DB.prepare(`insert or replace into duration_packages (id, created_at, updated_at, organization_id, label, days, unit, day_sets, max_count, active)
    values (?, 0, 0, ?, ?, ?, ?, ?, ?, ?)`).bind(id, TEST_ORG, label, length, unit, JSON.stringify(sets), max, active).run();
const weekly = () => period("dur_week", "Weekly", 1, "weeks", [MON_FRI, ALL_WEEK], 4);
const fiveDays = { periodId: "dur_week", weekdays: MON_FRI };
const stored = (id: string) => env.DB.prepare("select days, delivery_weekdays from orders where id = ?").bind(id).first();

test("create stores the chosen weekdays and the derived day count", async () => {
  await weekly();
  // A client cannot say how many days: whatever it sends is not read.
  const id = await create({ ...fiveDays, count: 2, days: 99 });
  expect(await stored(id)).toEqual({ days: 10, delivery_weekdays: JSON.stringify(MON_FRI) });
  const o = await svc().get(id);
  expect(o?.deliveries).toHaveLength(10);
  expect(o?.totalAed).toBe(900);
  expect(o?.activity[0].data).toMatchObject({ period: "Weekly", days: 10 });
});

test("create refuses a set, count or inactive period not on sale", async () => {
  await weekly();
  await period("dur_off", "Old", 1, "weeks", [MON_FRI], 4, 0);
  await period("dur_long", "Year", 52, "weeks", [ALL_WEEK], 4);
  for (const over of [
    { ...fiveDays, count: 5 },
    { ...fiveDays, count: 0 },
    { ...fiveDays, weekdays: ["mon", "wed"], count: 1 },
    { periodId: "dur_off", weekdays: MON_FRI, count: 1 },
    { periodId: "dur_nope", weekdays: MON_FRI, count: 1 },
    { periodId: "dur_long", weekdays: ALL_WEEK, count: 1 },
  ]) {
    expect(await svc().create({ ...base, ...over } as never, owner), JSON.stringify(over)).toEqual({ ok: false, code: "invalid" });
    expect(await svc().quote("msz_full", { period: over.periodId, set: over.weekdays.join(","), count: over.count }, ALL_MEALS), JSON.stringify(over)).toBeNull();
  }
});

test("delivery dates follow the set and skip holidays", async () => {
  await weekly();
  await env.DB.batch([
    env.DB.prepare("delete from holidays"),
    env.DB.prepare("insert into holidays (id, created_at, updated_at, organization_id, date, name) values ('hol_a', 0, 0, ?, '2026-12-10', 'Closed')").bind(TEST_ORG),
  ]);
  const o = await svc().get(await create({ ...fiveDays, count: 1 }));
  expect(o?.deliveries.map((d) => d.date)).toEqual(["2026-12-09", "2026-12-11", "2026-12-14", "2026-12-15", "2026-12-16"]);
  await env.DB.prepare("delete from holidays").run();
});

test("an order period discount applies to the days that period gives", async () => {
  await period("dur_month", "Monthly", 4, "weeks", [[...MON_FRI, "sat"]], 6);
  await env.DB.prepare("insert into discounts (id, created_at, updated_at, organization_id, label, kind, target_id, min_days, pct) values ('dsc_24', ?, ?, ?, 'Month', 'delivery', 'dur_month', 0, 1000)").bind(NOW, NOW, TEST_ORG).run();
  const id = await create({ periodId: "dur_month", weekdays: [...MON_FRI, "sat"], count: 1 });
  expect((await stored(id))?.days).toBe(24);
  expect((await svc().get(id))?.totalAed).toBe(1944);
});

test("an order delivers, and makes up a pause, on its own set of days", async () => {
  await period("dur_mwf", "MWF", 1, "weeks", [["mon", "wed", "fri"]], 1);
  const id = await create({ periodId: "dur_mwf", weekdays: ["fri", "mon", "wed"], count: 1 });
  const o = await svc().get(id);
  expect(o?.deliveryWeekdays).toEqual(["mon", "wed", "fri"]);
  expect(o?.deliveries.map((d) => d.date)).toEqual(["2026-12-09", "2026-12-11", "2026-12-14"]);
  await svc().pauseDay(id, "2026-12-11", owner);
  expect((await svc().get(id))?.deliveries.at(-1)?.date).toBe("2026-12-16");
  expect(await svc().create({ ...base, periodId: "dur_mwf", weekdays: ["mon", "wed", "fri"], count: 1, startDate: "2026-12-24" }, owner)).toEqual({ ok: false, code: "invalid" });
});

test("an order with no weekdays of its own still pauses onto the kitchen's own days", async () => {
  await weekly();
  // 9 to 12 December, ending on a Saturday.
  const id = await create(days(4));
  await env.DB.prepare("update orders set delivery_weekdays = null where id = ?").bind(id).run();
  await svc().pauseDay(id, "2026-12-10", owner);
  // Sunday the 13th is sold now, through the Every day set, but not to this order.
  expect((await svc().get(id))?.deliveries.at(-1)?.date).toBe("2026-12-14");
});

test("a make-up day skips the days the customer's next order already delivers", async () => {
  const first = await create();
  await create({ startDate: "2026-12-16", ...days(3) });
  expect(await svc().pauseDay(first, "2026-12-10", owner)).toEqual({ ok: true, id: first });
  const o = await svc().get(first);
  // The next order runs Wed 16 to Fri 18 Dec.
  expect(o?.deliveries.filter((d) => d.status === "scheduled").map((d) => d.date).at(-1)).toBe("2026-12-19");
});

test("a paused day can be resumed though another order delivers on it too", async () => {
  const first = await create({ ...days(3) });
  await svc().pauseDay(first, "2026-12-09", owner);
  await create({ ...days(1) });
  expect(await svc().resumeDay(first, "2026-12-09", owner)).toEqual({ ok: true, id: first });
});

test("a size sells every valid pick of its meal times, priced by share", async () => {
  const [size] = await svc().mealSizes();
  expect(size.times.map((t) => t.key)).toEqual(["breakfast", "mid_morning", "lunch", "evening_snack", "dinner"]);
  expect(size.priceAed).toBe(90);
  expect(size.prices["lunch,dinner"]).toBe(45);
  expect(size.prices["breakfast,lunch,dinner"]).toBe(68);
  expect(size.prices["breakfast,mid_morning"]).toBe(34);
  expect(size.prices.breakfast).toBeUndefined();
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

const saveRule = (rule: { minMeals: number }) =>
  env.DB.prepare("insert into kitchen_settings (id, created_at, updated_at, organization_id, data) values ('kst_r', ?, ?, ?, ?)").bind(NOW, NOW, TEST_ORG, JSON.stringify(rule)).run();

test("with no saved minimums a size carries the default rule of 2 meals", async () => {
  expect((await svc().mealSizes())[0].rule).toEqual({ minMeals: 2 });
});

test("the saved minimums decide which picks are sold, priced and accepted", async () => {
  await saveRule({ minMeals: 1 });
  const [size] = await svc().mealSizes();
  expect(size.rule).toEqual({ minMeals: 1 });
  expect(size.prices.lunch).toBe(23);
  expect(size.prices.breakfast).toBeGreaterThan(0);
  expect(await svc().quote("msz_full", dayPick(6), ["lunch"])).not.toBeNull();
  expect((await svc().get(await create({ meals: ["lunch"] })))?.meals).toBe("lunch");
});

test("the server refuses a pick below the saved minimums, whatever the client sends", async () => {
  await saveRule({ minMeals: 3 });
  const [size] = await svc().mealSizes();
  expect(Object.keys(size.prices)).toHaveLength(16);
  for (const meals of [["lunch", "dinner"], ["breakfast", "lunch"], ["lunch"]]) {
    expect(await svc().create({ ...base, meals }, owner), meals.join()).toEqual({ ok: false, code: "invalid" });
    expect(await svc().quote("msz_full", dayPick(6), meals), meals.join()).toBeNull();
  }
  expect(await svc().create({ ...base, meals: ["breakfast", "lunch", "dinner"] }, owner)).toMatchObject({ ok: true });
  const asked = (meals: string) => svc().prices([{ plan: "balanced", portion: "medium", meals, ...dayPick(6) }]);
  expect(await asked("breakfast,lunch,dinner")).not.toEqual([null]);
  expect(await asked("lunch,dinner")).toEqual([null]);
});

test("minimums the kitchen cannot meet leave nothing on sale", async () => {
  await saveRule({ minMeals: 6 });
  expect(await svc().mealSizes()).toEqual([]);
  expect(await svc().create(base, owner)).toEqual({ ok: false, code: "invalid" });
});

test("a size whose meal times are all switched off is not sold", async () => {
  await env.DB.prepare("update meal_times set active = 0").run();
  expect(await svc().mealSizes()).toEqual([]);
});

test("a pick costs its share of the base price, whatever the kitchen costs are", async () => {
  await env.DB.prepare("insert into kitchen_settings (id, created_at, updated_at, organization_id, data) values ('kst_1', ?, ?, ?, ?)")
    .bind(NOW, NOW, TEST_ORG, JSON.stringify({ packagingPerDay: 5, deliveryPerDay: 10, labourPerDay: 5 })).run();
  expect((await svc().mealSizes())[0].prices).toMatchObject({ "lunch,dinner": 45, "breakfast,lunch,dinner": 68 });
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

test("an order keeps only a delivery slot the kitchen offers, and staff can change it", async () => {
  // No slots offered: a slot sent anyway is refused, none is kept.
  expect(await svc().create({ ...base, deliverySlot: "06:00-09:00" }, owner)).toEqual({ ok: false, code: "invalid" });
  await createSettingsService(getDb(env), TEST_ORG, () => NOW).saveDeliverySlots(["03:00-06:00", "06:00-09:00"], owner);
  expect(await svc().create({ ...base, deliverySlot: "09:00-12:00" }, owner)).toEqual({ ok: false, code: "invalid" });
  const id = await create({ deliverySlot: "06:00-09:00" });
  expect((await svc().get(id))?.deliverySlot).toBe("06:00-09:00");

  expect(await svc().setSlot(id, "09:00-12:00", owner)).toEqual({ ok: false, code: "invalid" });
  expect(await svc().setSlot(id, "03:00-06:00", owner)).toEqual({ ok: true, id });
  expect(await svc().setSlot(id, null, owner)).toEqual({ ok: true, id });
  const o = await svc().get(id);
  expect(o?.deliverySlot).toBeNull();
  expect(o?.activity.filter((a) => a.type === "slot_changed").map((a) => a.data?.to)).toEqual([null, "03:00-06:00"]);
});

const customStmt = () =>
  env.DB.prepare(`insert or replace into duration_packages (id, created_at, updated_at, organization_id, label, days, unit, day_sets, max_count, sort_order)
    values ('dur_custom', 0, 0, ?, 'Custom', 6, 'custom', ?, 1, 10)`).bind(TEST_ORG, JSON.stringify([["mon", "tue", "wed", "thu", "fri", "sat"]]));
const range = { ...base, periodId: "dur_custom", count: 1, startDate: "2026-12-09", endDate: "2026-12-16" };

test("a custom order is priced and booked from its two dates, whatever count is sent", async () => {
  await customStmt().run();
  const o = await svc().get(await create({ ...range, count: 300 }));
  expect(o?.deliveries.map((d) => d.date)).toEqual(["2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-14", "2026-12-15", "2026-12-16"]);
  expect(o).toMatchObject({ days: 7, totalAed: 630 });
});

test("a custom pick is refused below the fewest days, backwards, without an end or too soon", async () => {
  await customStmt().run();
  expect(await svc().create({ ...range, endDate: "2026-12-12" }, owner)).toEqual({ ok: false, code: "invalid" });
  expect(await svc().create({ ...range, endDate: "2026-12-01" }, owner)).toEqual({ ok: false, code: "invalid" });
  expect(await svc().create({ ...range, endDate: undefined }, owner)).toEqual({ ok: false, code: "invalid" });
  expect(await svc().create({ ...range, startDate: "2026-12-07" }, owner)).toEqual({ ok: false, code: "start_too_soon" });
});

test("the price shown for custom dates counts holidays out of the discounted total", async () => {
  await customStmt().run();
  await env.DB.batch([
    env.DB.prepare(`insert into discounts (id, created_at, updated_at, organization_id, label, kind, target_id, min_days, pct) values ('dsc_7', 0, 0, ?, 'Custom off', 'delivery', 'dur_custom', 0, 1000)`).bind(TEST_ORG),
  ]);
  const pick = { period: "dur_custom", set: "mon,tue,wed,thu,fri,sat", count: 1, start: "2026-12-09", end: "2026-12-16" };
  expect(await svc().quote("msz_full", pick, ALL_MEALS)).toMatchObject({ discount: 6300, total: 56700 });
  await createSettingsService(getDb(env), TEST_ORG, () => NOW).addHoliday({ date: "2026-12-14", name: "Off" }, owner);
  expect(await svc().quote("msz_full", pick, ALL_MEALS)).toMatchObject({ discount: 5400, total: 48600 });
  expect(await svc().quote("msz_full", { ...pick, start: "2026-12-01" }, ALL_MEALS)).toBeNull();
});

test("a meal the plan has no dish for is not on sale", async () => {
  const offered = async () => (await svc().mealSizes()).find((m) => m.id === "msz_full")?.times.map((t) => t.key);
  expect(await offered()).toContain("dinner");
  await env.DB.prepare("update dishes set active = 0 where category = 'dinner'").run();
  expect(await offered()).not.toContain("dinner");
  expect(await offered()).toContain("lunch");
  await env.DB.prepare("update dishes set active = 0 where category = 'lunch'").run();
  expect(await offered()).toContain("breakfast");
  await env.DB.prepare("update dishes set active = 0 where category <> 'breakfast'").run();
  expect(await offered()).toBeUndefined();
});
test("a vegetarian-only plan sells a meal only while it has a vegetarian dish for it", async () => {
  const offered = async () => (await svc().mealSizes()).find((m) => m.id === "msz_full")?.times.map((t) => t.key);
  await env.DB.prepare("update dishes set veg = 0 where category = 'dinner'").run();
  expect(await offered()).toContain("dinner");
  await env.DB.prepare("update plans set veg_only = 1 where id = 'pln_b'").run();
  expect(await offered()).not.toContain("dinner");
});

test("a time with two foods is not on sale while one of them has no dish", async () => {
  const offered = async () => (await svc().mealSizes()).find((m) => m.id === "msz_full")?.times.map((t) => t.key);
  await env.DB.prepare(`insert into dish_categories (id, created_at, updated_at, organization_id, key, label, enabled, sort_order, tu_unit_size)
    select 'slt_snack', 0, 0, organization_id, 'evening_snack', 'Evening snack', 1, 0, 100 from meal_size_items where id = 'msi_msz_full_evening_snack'`).run();
  await env.DB.prepare(`insert into category_meal_times (id, created_at, updated_at, organization_id, category_id, meal_time_id)
    select 'cmt_snack', 0, 0, organization_id, id, 'mtm_dinner' from dish_categories where key = 'evening_snack' and organization_id = (select organization_id from meal_size_items where id = 'msi_msz_full_evening_snack')`).run();
  expect(await offered()).toContain("dinner");
  await env.DB.prepare("update dishes set active = 0 where category = 'evening_snack'").run();
  expect(await offered()).not.toContain("dinner");
});

const statuses = async (id: string) => Object.fromEntries((await svc().get(id))!.deliveries.map((d) => [d.date, d.status]));

test("staff move a day to a chosen date", async () => {
  const id = await create();
  expect(await svc().moveDay(id, "2026-12-10", "2026-12-17", owner)).toEqual({ ok: true, id });
  expect(await statuses(id)).toMatchObject({ "2026-12-10": "paused", "2026-12-17": "scheduled" });
});

test("staff move a paused day again", async () => {
  const id = await create();
  await svc().moveDay(id, "2026-12-10", "2026-12-17", owner);
  expect(await svc().moveDay(id, "2026-12-10", "2026-12-18", owner)).toEqual({ ok: true, id });
  const now = await statuses(id);
  expect(now["2026-12-17"]).toBeUndefined();
  expect(now["2026-12-18"]).toBe("scheduled");
});

test("a day past its cut-off cannot be moved", async () => {
  const id = await create();
  expect(await svc(Date.parse("2026-12-10T06:00:00Z")).moveDay(id, "2026-12-10", "2026-12-17", owner)).toEqual({ ok: false, code: "too_late" });
});

test("bulk changes ignore customer pause limits and stop at the first refusal", async () => {
  const id = await create();
  await createSettingsService(getDb(env), TEST_ORG, () => NOW).savePauseLimits({ maxPauses: 1, maxPauseDays: 1, maxPauseStretch: 1 }, owner);
  expect(await svc().changeDays(id, { pause: ["2026-12-10", "2026-12-11"], resume: [] }, owner)).toEqual({ ok: true, done: 2 });
  expect(await svc().changeDays(id, { pause: ["2026-12-12", "2027-01-30"], resume: [] }, owner)).toEqual({ ok: false, code: "not_found", done: 1 });
});

test("offered dates cover scheduled and paused days", async () => {
  const id = await create();
  await svc().pauseDay(id, "2026-12-10", owner);
  const options = await svc().moveOptions(id);
  expect(options["2026-12-09"]).toContain("2026-12-18");
  expect(options["2026-12-09"].every((d) => d > "2026-12-09")).toBe(true);
  expect(options["2026-12-10"]).toContain("2026-12-18");
});

test("another organisation cannot change the days", async () => {
  const id = await create();
  const other = svc(NOW, "org_other");
  expect(await other.moveDay(id, "2026-12-10", "2026-12-17", owner)).toEqual({ ok: false, code: "not_found" });
  expect(await other.changeDays(id, { pause: ["2026-12-10"], resume: [] }, owner)).toEqual({ ok: false, code: "not_found", done: 0 });
});

const datesOf = async (id: string) => (await svc().get(id))!.deliveries.map((d) => d.date);

test("staff move the start of a plan that has not started, and the days follow", async () => {
  const id = await create();
  expect(await svc().setStartDate(id, "2026-12-16", owner)).toEqual({ ok: true, id });
  expect(await datesOf(id)).toEqual(["2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-21", "2026-12-22"]);
  const o = await svc().get(id);
  expect(o?.startDate).toBe("2026-12-16");
  expect(o?.activity[0]).toMatchObject({ type: "start_changed", data: { from: "2026-12-09", to: "2026-12-16" } });
});

test("a waiting order only takes the new start date", async () => {
  const id = await create({ payBy: "prepaid" });
  expect(await svc().setStartDate(id, "2026-12-16", owner)).toEqual({ ok: true, id });
  expect((await svc().get(id))?.startDate).toBe("2026-12-16");
  expect(await datesOf(id)).toEqual([]);
});

test("a new start date resets paused days", async () => {
  const id = await create();
  await svc().pauseDay(id, "2026-12-10", owner);
  await svc().setStartDate(id, "2026-12-16", owner);
  expect(Object.values(await statuses(id))).toEqual(Array(6).fill("scheduled"));
});

test("a start date is refused once a cut-off has passed, or when the new date cannot be used", async () => {
  const id = await create();
  const before = await datesOf(id);
  expect(await svc(Date.parse("2026-12-09T06:00:00Z")).setStartDate(id, "2026-12-16", owner)).toEqual({ ok: false, code: "too_late" });
  expect(await svc().setStartDate(id, "2026-12-13", owner)).toEqual({ ok: false, code: "invalid" });
  expect(await svc().setStartDate(id, "2026-12-08", owner)).toEqual({ ok: false, code: "start_too_soon" });
  expect(await svc(NOW, "org_other").setStartDate(id, "2026-12-16", owner)).toEqual({ ok: false, code: "not_found" });
  expect(await datesOf(id)).toEqual(before);
});

test("a start date cannot put two plans on one day", async () => {
  const id = await create();
  await create({ startDate: "2026-12-16" });
  const before = await datesOf(id);
  expect(await svc().setStartDate(id, "2026-12-16", owner)).toEqual({ ok: false, code: "overlap" });
  expect(await datesOf(id)).toEqual(before);
});

const addressRow = (id: string, customer: string, building: string) =>
  env.DB.prepare("insert into customer_addresses (id, created_at, updated_at, organization_id, customer_id, building, area) values (?, ?, ?, ?, ?, ?, 'Marina')").bind(id, NOW, NOW, TEST_ORG, customer, building).run();

test("a new order address changes the saved link and the text together", async () => {
  const id = await create();
  await addressRow("cad_b", "cus_a", "Tower 3");
  expect(await svc().setAddress(id, "cad_b", owner)).toEqual({ ok: true, id });
  expect((await env.DB.prepare("select address_id, address_text from orders where id = ?").bind(id).first())).toEqual({ address_id: "cad_b", address_text: "Tower 3, Marina, Dubai" });
  expect((await svc().get(id))?.activity[0]).toMatchObject({ type: "address_changed", data: { from: "Villa 12, Al Barsha, Dubai", to: "Tower 3, Marina, Dubai" } });
});

test("an address of someone else, a cancelled order or another organisation is refused", async () => {
  const id = await create();
  await env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name, phone) values ('cus_b', ?, ?, ?, 'Bala', '0509999999')").bind(NOW, NOW, TEST_ORG).run();
  await addressRow("cad_other", "cus_b", "Tower 9");
  expect(await svc().setAddress(id, "cad_other", owner)).toEqual({ ok: false, code: "invalid" });
  expect(await svc(NOW, "org_other").setAddress(id, "cad_a", owner)).toEqual({ ok: false, code: "not_found" });
  await svc().cancel(id, owner);
  expect(await svc().setAddress(id, "cad_a", owner)).toEqual({ ok: false, code: "not_found" });
});

test("order notes are saved, cleared and logged", async () => {
  const id = await create();
  expect(await svc().setNotes(id, "Ring twice", owner)).toEqual({ ok: true, id });
  expect((await svc().get(id))?.notes).toBe("Ring twice");
  await svc().setNotes(id, null, owner);
  const o = await svc().get(id);
  expect(o?.notes).toBeNull();
  expect(o?.activity.filter((a) => a.type === "notes_changed")).toHaveLength(2);
  expect(await svc(NOW, "org_other").setNotes(id, "x", owner)).toEqual({ ok: false, code: "not_found" });
});

test("only staff who can sign in may own an order", async () => {
  const id = await create();
  await env.DB.batch([
    env.DB.prepare("insert into users (id, name, email, status, password_set, created_at, updated_at) values ('usr_s', 'Sana', 's@x.io', 'active', 1, ?, ?)").bind(NOW, NOW),
    env.DB.prepare("insert into members (id, organization_id, user_id, role, created_at) values ('mem_s', ?, 'usr_s', 'member', ?)").bind(TEST_ORG, NOW),
  ]);
  expect(await svc().setOwner(id, "usr_nobody", owner)).toEqual({ ok: false, code: "invalid" });
  expect(await svc().setOwner(id, "usr_s", owner)).toEqual({ ok: true, id });
  expect((await svc().get(id))?.ownerName).toBe("Sana");
  expect(await svc().setOwner(id, null, owner)).toEqual({ ok: true, id });
  expect((await svc().get(id))?.ownerId).toBeNull();
  expect(await svc(NOW, "org_other").setOwner(id, "usr_s", owner)).toEqual({ ok: false, code: "not_found" });
});

const log = (orderId: string, n: number, over: { at?: number; by?: string | null; type?: string } = {}) =>
  env.DB.batch(
    Array.from({ length: n }, () =>
      env.DB.prepare("insert into order_activity (id, created_at, created_by, organization_id, order_id, type, data) values (?, ?, ?, ?, ?, ?, '{}')")
        .bind(`oac_t${seq++}`, over.at ?? NOW, over.by ?? null, TEST_ORG, orderId, over.type ?? "slot_changed"),
    ),
  );
let seq = 0;
const emptied = async () => {
  const id = await create();
  await env.DB.prepare("delete from order_activity").run();
  return id;
};

test("activity comes fifty at a time, without repeats when the times are equal", async () => {
  const id = await emptied();
  await log(id, 60);
  const first = await svc().activityPage(id, {});
  expect(first.rows).toHaveLength(50);
  expect((await svc().get(id))?.activityNext).toBe(first.next);
  const rest = await svc().activityPage(id, { cursor: first.next! });
  expect(rest.rows).toHaveLength(10);
  expect(rest.next).toBeNull();
  expect(new Set([...first.rows, ...rest.rows].map((r) => r.id)).size).toBe(60);
  expect((await svc(NOW, "org_other").activityPage(id, {})).rows).toEqual([]);
});

test("activity filters by type and by who did it", async () => {
  const id = await emptied();
  await env.DB.batch([
    env.DB.prepare("insert into users (id, name, email, status, created_at, updated_at) values ('usr_c', 'Cara', 'c@x.io', 'active', ?, ?)").bind(NOW, NOW),
    env.DB.prepare("insert into members (id, organization_id, user_id, role, created_at) values ('mem_o', ?, 'usr_o', 'owner', ?)").bind(TEST_ORG, NOW),
  ]);
  await log(id, 1, { by: "usr_o", type: "paused" });
  await log(id, 1, { by: "usr_c", type: "resumed" });
  await log(id, 1, { by: null, type: "started" });
  const types = async (q: Parameters<ReturnType<typeof svc>["activityPage"]>[1]) => (await svc().activityPage(id, q)).rows.map((r) => [r.type, r.actorKind]);
  expect(await types({ by: "staff" })).toEqual([["paused", "staff"]]);
  expect(await types({ by: "customer" })).toEqual([["resumed", "customer"]]);
  expect(await types({ by: "system" })).toEqual([["started", "system"]]);
  expect(await types({ type: "resumed" })).toEqual([["resumed", "customer"]]);
});

test("activity dates are whole days in the kitchen's time zone", async () => {
  const id = await emptied();
  // 23:30 on 8 Dec and 00:30 on 9 Dec in Dubai.
  await log(id, 1, { at: Date.parse("2026-12-08T19:30:00Z"), type: "paused" });
  await log(id, 1, { at: Date.parse("2026-12-08T20:30:00Z"), type: "resumed" });
  expect((await svc().activityPage(id, { from: "2026-12-09", to: "2026-12-09" })).rows.map((r) => r.type)).toEqual(["resumed"]);
  expect((await svc().activityPage(id, { to: "2026-12-08" })).rows.map((r) => r.type)).toEqual(["paused"]);
});

test("payment entries are left out unless the viewer may see payments", async () => {
  const id = await emptied();
  for (const type of ["paused", "payment", "payment_link", "payment_cancelled", "refund", "stripe_refund", "dispute", "reference_changed"]) await log(id, 1, { type });
  expect((await svc().activityPage(id, {})).rows.map((r) => r.type)).toEqual(["paused"]);
  expect((await svc().activityPage(id, { type: "payment" })).rows).toEqual([]);
  expect((await svc().get(id))?.activity.map((r) => r.type)).toEqual(["paused"]);
  expect((await svc().activityPage(id, {}, true)).rows).toHaveLength(8);
  expect((await svc().get(id, true))?.activity).toHaveLength(8);
});
