import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, ALL_MEALS, mealSizeStmts, TEST_ORG, days, dayPick } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { createOrderService } from "../../orders/service";
import { createDraftService } from "../service";

// Tue 8 Dec 2026, 10:00 in Dubai.
const NOW = Date.parse("2026-12-08T06:00:00Z");
const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const owner = actorOf("usr_o", "Olive", "owner");
const picks = { plan: "balanced", portion: "medium" as const, meals: ALL_MEALS.join(","), ...dayPick(6) };
const drafts = (now = NOW) => createDraftService(getDb(env), TEST_ORG, () => now);
const later = () => drafts(NOW + 31 * MIN).list({ page: 1 }, ["customer:read"]);
const count = async () => (await env.DB.prepare("select count(*) as n from checkout_drafts").first<{ n: number }>())!.n;
const order = (waiting: boolean, customerId = "cus_a", startDate = "2026-12-09") =>
  createOrderService(getDb(env), TEST_ORG, () => NOW).create({ customerId, mealSizeId: "msz_full", meals: ALL_MEALS, ...days(6), startDate }, owner, { waiting });

beforeAll(applyMigrations);

beforeEach(async () => {
  await env.DB.batch([
    ...mealSizeStmts(NOW),
    env.DB.prepare("delete from checkout_drafts"),
    env.DB.prepare("delete from customers"),
    env.DB.prepare("delete from users"),
    env.DB.prepare("insert into users (id, name, email, status, created_at, updated_at) values ('usr_o', 'Olive', 'o@x.io', 'active', ?, ?)").bind(NOW, NOW),
    ...["cus_a", "cus_b"].map((id) =>
      env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name, phone) values (?, ?, ?, ?, ?, ?)").bind(id, NOW, NOW, TEST_ORG, id, id === "cus_a" ? "0501234567" : null),
    ),
  ]);
});

test("one draft per customer, listed with its price once it has sat for half an hour and for 30 days", async () => {
  await drafts().save("cus_a", { ...picks, count: 26 });
  await drafts().save("cus_a", picks);
  expect(await count()).toBe(1);
  expect((await drafts(NOW + 29 * MIN).list({ page: 1 }, ["customer:read"])).total).toBe(0);
  expect((await drafts(NOW + 30 * DAY + MIN).list({ page: 1 }, ["customer:read"])).total).toBe(0);
  const [row] = (await later()).rows;
  expect(row).toMatchObject({ customerId: "cus_a", customerName: "cus_a", phone: "0501234567", count: 6, totalAed: 540 });
});

test("a pick that is no longer sold has no price", async () => {
  await drafts().save("cus_a", { ...picks, plan: "gone" });
  expect((await later()).rows[0].totalAed).toBeNull();
});

test("newest first, and a dismissed draft comes back when it is saved again", async () => {
  await drafts().save("cus_a", picks);
  await drafts(NOW + MIN).save("cus_b", picks);
  const list = await drafts(NOW + 32 * MIN).list({ page: 1 }, ["customer:read"]);
  expect(list.rows.map((r) => r.customerId)).toEqual(["cus_b", "cus_a"]);
  expect(await drafts().dismiss(list.rows[1].id)).toBe(true);
  expect((await later()).rows).toHaveLength(0);
  await drafts().save("cus_a", picks);
  expect((await later()).rows.map((r) => r.customerId)).toEqual(["cus_a"]);
});

test.each([
  ["a customer's own order", true],
  ["a staff order", false],
])("%s takes the draft with it", async (_, waiting) => {
  await drafts().save("cus_a", picks);
  await drafts().save("cus_b", picks);
  expect((await order(waiting)).ok).toBe(true);
  expect((await later()).rows.map((r) => r.customerId)).toEqual(["cus_b"]);
});

test("no draft while an order waits for staff, and a refused order keeps the draft", async () => {
  await order(true);
  await drafts().save("cus_a", picks);
  expect(await count()).toBe(0);
  await drafts().save("cus_b", picks);
  expect(await order(false, "cus_b")).toMatchObject({ ok: true });
  await drafts().save("cus_b", picks);
  expect(await order(false, "cus_b", "2026-12-08")).toMatchObject({ ok: false });
  expect(await count()).toBe(1);
});

test("search and filters narrow the list, and the phone is searched only with customer:read", async () => {
  await drafts().save("cus_a", picks);
  await drafts().saveGuest("guest@x.io", "Gina", picks);
  const find = async (by: { q?: string; plan?: string; who?: "customer" | "visitor" }, may = ["customer:read"]) =>
    (await drafts(NOW + 31 * MIN).list({ page: 1, ...by }, may)).rows.map((r) => r.customerName);
  expect(await find({ q: "gin" })).toEqual(["Gina"]);
  expect(await find({ who: "customer" })).toEqual(["cus_a"]);
  expect(await find({ who: "visitor" })).toEqual(["Gina"]);
  expect(await find({ plan: "gone" })).toEqual([]);
  expect(await find({ q: "0501234567" })).toEqual(["cus_a"]);
  expect(await find({ q: "0501234567" }, ["order:read"])).toEqual([]);
  expect(await find({ q: "guest@x" }, ["order:read"])).toEqual([]);
});

test("the phone number needs customer:read", async () => {
  await drafts().save("cus_a", picks);
  const [row] = (await drafts(NOW + 31 * MIN).list({ page: 1 }, ["order:read"])).rows;
  expect(row).toMatchObject({ customerId: "cus_a", phone: null });
});

test("the size in the line is its current name, and blank once the size is gone", async () => {
  const picked = async () => (await later()).rows[0].picked;
  await drafts().save("cus_a", picks);
  expect(await picked()).toContain("Balanced, Medium, ");
  await env.DB.prepare("update portion_sizes set name = 'Regular' where key = 'medium'").run();
  expect(await picked()).toContain("Balanced, Regular, ");
  await env.DB.prepare("delete from portion_sizes where key = 'medium'").run();
  expect(await picked()).not.toMatch(/medium|regular/i);
});

test("a draft keeps period, set and count, and shows blank for a removed period", async () => {
  await env.DB.prepare(`insert or replace into duration_packages (id, created_at, updated_at, organization_id, label, days, unit, day_sets, max_count)
    values ('dur_week', 0, 0, ?, 'Weekly', 1, 'weeks', '[["mon","tue","wed","thu","fri"]]', 4)`).bind(TEST_ORG).run();
  await drafts().save("cus_a", { ...picks, period: "dur_week", set: "mon,tue,wed,thu,fri", count: 2 });
  expect(await env.DB.prepare("select period_id, period_count, weekdays, days, freq from checkout_drafts").first()).toEqual({
    period_id: "dur_week", period_count: 2, weekdays: "mon,tue,wed,thu,fri", days: 10, freq: null,
  });
  let row = (await later()).rows[0];
  expect(row).toMatchObject({ period: "dur_week", set: "mon,tue,wed,thu,fri", count: 2, totalAed: 900 });
  expect(row.picked).toMatch(/, Weekly, Mon–Fri, x2$/);
  await env.DB.prepare("delete from duration_packages where id = 'dur_week'").run();
  row = (await later()).rows[0];
  expect(row.totalAed).toBeNull();
  expect(row.picked).not.toMatch(/Weekly|Mon–Fri|x2/);
  // A checkout saved before order periods has none of them.
  await env.DB.prepare("update checkout_drafts set period_id = null, period_count = null, weekdays = null").run();
  row = (await later()).rows[0];
  expect(row).toMatchObject({ totalAed: null });
  expect(row.period).toBeUndefined();
});

test("a pick the period does not offer is not kept", async () => {
  await drafts().save("cus_a", { ...picks, set: "mon" });
  await drafts().save("cus_a", { ...picks, period: undefined });
  expect(await count()).toBe(0);
});

test("a visitor who never entered their code is kept by email, shown without a customer, and handed over when they sign in", async () => {
  await drafts().saveGuest("Vee@X.io", "Vee", { ...picks, count: 26 });
  await drafts().saveGuest("vee@x.io", "", picks);
  expect(await count()).toBe(1);
  const [row] = (await later()).rows;
  expect(row).toMatchObject({ customerId: null, customerName: "Vee", email: "vee@x.io", phone: null, count: 6, totalAed: 540 });
  // Without customer:read the email stays on the server, and the name does not fall back to it.
  await drafts().saveGuest("anon@x.io", "", picks);
  const hidden = await drafts(NOW + 31 * MIN).list({ page: 1 }, []);
  expect(hidden.rows.map((r) => [r.customerName, r.email])).toEqual(expect.arrayContaining([["Vee", null], ["Visitor", null]]));
  await drafts().save("cus_a", picks, "VEE@x.io");
  expect((await later()).rows.map((r) => r.customerId ?? r.email)).toEqual(expect.arrayContaining(["cus_a", "anon@x.io"]));
  expect(await count()).toBe(2);
});

test("a custom draft keeps its first and last day, and has no price once the first day has passed", async () => {
  await env.DB.prepare(`insert or replace into duration_packages (id, created_at, updated_at, organization_id, label, days, unit, day_sets, max_count)
    values ('dur_custom', 0, 0, ?, 'Custom', 6, 'custom', '[["mon","tue","wed","thu","fri","sat"]]', 1)`).bind(TEST_ORG).run();
  await drafts().save("cus_a", { ...picks, period: "dur_custom", count: 1, start: "2026-12-09", end: "2026-12-16" });
  expect((await later()).rows[0]).toMatchObject({ start: "2026-12-09", end: "2026-12-16", totalAed: 630, picked: expect.stringContaining("Custom, Mon–Sat, Wed 9 Dec to Wed 16 Dec") });
  expect((await drafts(NOW + 3 * DAY).list({ page: 1 }, ["customer:read"])).rows[0].totalAed).toBeNull();
});
