import { env } from "cloudflare:test";
import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import * as XLSX from "xlsx";
import { sheets } from "../../../../scripts/lib/kitchen-fixture";
import { kitchenSql, type Sheets } from "../../../../scripts/lib/kitchen-sql";
import { actorOf, ensureTestOrg, insertOrg, insertUser, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import type { Actor } from "../../auth/actor";
import { importFromForm, importPreview, importWorkbook } from "../service";

const workbook = (from: Sheets) => {
  const book = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(from)) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), name);
  return new Uint8Array(XLSX.write(book, { type: "array", bookType: "xlsx" }));
};
const GOOD = workbook(sheets);

// Every table a reimport touches.
const TABLES = [
  "orders", "payments", "deliveries", "order_activity", "meal_selections", "menu_weeks", "menu_items", "inquiries", "tickets", "wallet_entries", "coin_entries", "referrals",
  "relay_outbox", "discounts", "meal_size_items", "meal_sizes", "dish_plans", "recipe_lines", "dishes", "category_plans", "dish_categories",
  "food_categories", "meal_times", "ingredients", "plans", "kitchen_settings", "duration_packages", "customers", "audit_log",
];
const one = async <T>(query: string) => (await env.DB.prepare(query).first<T>())!;
const run = (query: string, ...values: (string | number | null)[]) => env.DB.prepare(query).bind(...values).run();
const counts = async (org = TEST_ORG) =>
  Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, (await one<{ n: number }>(`SELECT count(*) AS n FROM ${t} WHERE organization_id = '${org}'`)).n])));

let owner: Actor;
let userId: string;
beforeAll(async () => {
  await applyMigrations();
  await ensureTestOrg();
  userId = await insertUser("owner@gharka.test", "owner");
  owner = actorOf(userId, "Owner", "owner");
});
beforeEach(async () => {
  // Children first.
  const wipe = [
    "meal_selections", "coin_entries", "referrals", "wallet_entries", "inquiries", "tickets", "payments", "deliveries", "order_activity", "orders", "menu_weeks", "relay_outbox",
    "discounts", "meal_size_items", "meal_sizes", "dish_plans", "recipe_lines", "dishes", "category_plans", "dish_categories", "food_categories",
    "meal_times", "ingredients", "plan_sizes", "portion_sizes", "plans", "kitchen_settings", "duration_packages", "customers", "audit_log",
  ];
  await env.DB.batch(wipe.map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
});

const load = (bytes: Uint8Array, replace = false, actor = owner) => importWorkbook(getDb(env), actor, bytes, { replace });

/** A kitchen in use: an order with everything that can hang off it, a released menu week and two discounts. */
async function inUse(org = TEST_ORG, tag = "a") {
  await env.DB.batch(kitchenSql(sheets, org, 1).statements.map((s) => env.DB.prepare(s)));
  const id = async (table: string) => (await one<{ id: string }>(`SELECT id FROM ${table} WHERE organization_id = '${org}' LIMIT 1`)).id;
  const [dish, category, size] = [await id("dishes"), await id("dish_categories"), await id("meal_sizes")];
  const base = "id, created_at, updated_at, organization_id";
  await run(`INSERT INTO customers (${base}, name, email) VALUES (?, 1, 1, ?, 'Asha', 'asha@x.test')`, `cus_${tag}`, org);
  await run(
    `INSERT INTO orders (${base}, customer_id, plan_key, tier, meals, days, start_date, price_per_day, total, status, payment_status, source, meal_size_id)
     VALUES (?, 1, 1, ?, ?, 'balanced', 'M', 'full', 6, '2026-12-01', 9000, 54000, 'active', 'unpaid', 'staff', ?)`,
    `ord_${tag}`, org, `cus_${tag}`, size,
  );
  await run(`INSERT INTO deliveries (${base}, order_id, date, status, cutoff_at) VALUES (?, 1, 1, ?, ?, '2026-12-01', 'scheduled', 1)`, `dlv_${tag}`, org, `ord_${tag}`);
  await run("INSERT INTO order_activity (id, created_at, organization_id, order_id, type) VALUES (?, 1, ?, ?, 'created')", `oac_${tag}`, org, `ord_${tag}`);
  await run(`INSERT INTO menu_weeks (${base}, week_start, order_cutoff) VALUES (?, 1, 1, ?, '2026-11-30', 1)`, `mnw_${tag}`, org);
  await run(`INSERT INTO menu_items (${base}, menu_week_id, day_of_week, category_id, dish_id) VALUES (?, 1, 1, ?, ?, 'mon', ?, ?)`, `mni_${tag}`, org, `mnw_${tag}`, category, dish);
  await run(
    `INSERT INTO meal_selections (${base}, order_id, menu_week_id, day_of_week, category_id, person_index, dish_id) VALUES (?, 1, 1, ?, ?, ?, 'mon', ?, 1, ?)`,
    `msl_${tag}`, org, `ord_${tag}`, `mnw_${tag}`, category, dish,
  );
  await pay(org, tag, "cancelled");
  await run(`INSERT INTO inquiries (${base}, name, stage, order_id) VALUES (?, 1, 1, ?, 'Asha', 'converted', ?)`, `inq_${tag}`, org, `ord_${tag}`);
  await run(
    `INSERT INTO tickets (${base}, customer_id, order_id, subject, category, last_message_at) VALUES (?, 1, 1, ?, ?, ?, 'Late', 'delivery', 1)`,
    `tkt_${tag}`, org, `cus_${tag}`, `ord_${tag}`,
  );
  await run("INSERT INTO wallet_entries (id, created_at, organization_id, customer_id, amount, type, order_id) VALUES (?, 1, ?, ?, 500, 'credit', ?)", `wal_${tag}`, org, `cus_${tag}`, `ord_${tag}`);
  await run("INSERT INTO coin_entries (id, created_at, organization_id, customer_id, coins, kind, order_id) VALUES (?, 1, ?, ?, -20, 'spend', ?)", `coi_s${tag}`, org, `cus_${tag}`, `ord_${tag}`);
  await run("INSERT INTO coin_entries (id, created_at, organization_id, customer_id, coins, kind) VALUES (?, 1, ?, ?, 50, 'give')", `coi_g${tag}`, org, `cus_${tag}`);
  await run(`INSERT INTO customers (${base}, name) VALUES (?, 1, 1, ?, 'Ref')`, `cus_r${tag}`, org);
  await run("INSERT INTO referrals (id, created_at, organization_id, referrer_customer_id, friend_customer_id, status, order_id) VALUES (?, 1, ?, ?, ?, 'rewarded', ?)", `ref_${tag}`, org, `cus_r${tag}`, `cus_${tag}`, `ord_${tag}`);
  for (const [key, event] of [["order_created", "order_created"], ["order_cancelled", "order_cancelled"]])
    await run(
      `INSERT INTO relay_outbox (id, created_at, organization_id, event, idempotency_key, recipient_id, recipient_email, status, attempts, next_attempt_at)
       VALUES (?, 1, ?, ?, ?, ?, 'asha@x.test', 'pending', 0, 1)`,
      `rob_${key}_${tag}`, org, event, `${key}:ord_${tag}`, `cus_${tag}`,
    );
  await run(`INSERT INTO discounts (${base}, label, kind, target_id, min_days, pct) VALUES (?, 1, 1, ?, 'Size off', 'meal_size', ?, 0, 500)`, `dsc_m${tag}`, org, size);
  await run(`INSERT INTO discounts (${base}, label, kind, min_days, pct) VALUES (?, 1, 1, ?, 'Every period off', 'delivery', 0, 500)`, `dsc_d${tag}`, org);
  await run(`INSERT INTO discounts (${base}, label, kind, target_id, min_days, pct) VALUES (?, 1, 1, ?, 'Period off', 'delivery', 'dur_gone', 0, 500)`, `dsc_p${tag}`, org);
}

const pay = (org: string, tag: string, status: string, { refunded = 0, expires = null as number | null, method = "stripe", session = null as string | null } = {}) =>
  run(
    `INSERT INTO payments (id, created_at, updated_at, organization_id, order_id, customer_id, method, status, amount, refunded, expires_at, session_id)
     VALUES (?, 1, 1, ?, ?, ?, ?, ?, 1000, ?, ?, ?)`,
    `pay_${status}_${tag}`, org, `ord_${tag}`, `cus_${tag}`, method, status, refunded, expires, session,
  );

describe("empty kitchen", () => {
  test("only an owner may import or see the counts", async () => {
    const admin = { ...owner, role: "admin" };
    expect(await load(GOOD, false, admin)).toEqual({ ok: false, code: "not_owner" });
    expect(await load(GOOD, true, admin)).toEqual({ ok: false, code: "not_owner" });
    expect(await importPreview(getDb(env), admin)).toBeNull();
  });

  test("loads once", async () => {
    expect(await load(GOOD)).toMatchObject({ ok: true, counts: { dishes: 2, recipeLines: 3, mealSizes: 6 } });
    expect(await counts()).toMatchObject({ dishes: 2, recipe_lines: 3, meal_sizes: 6, meal_times: 5, duration_packages: 3 });
    expect(await load(GOOD)).toEqual({ ok: false, code: "has_data" });
  });

  test("a file that is not the workbook is refused with the reason", async () => {
    expect(await load(workbook({ Other: [["x"]] }))).toMatchObject({ ok: false, code: "bad_workbook", reason: expect.stringContaining("sheet") });
  });

  test("a cell that looks like SQL is stored as text", async () => {
    const hostile = structuredClone(sheets);
    const name = "x'); DELETE FROM users; --";
    hostile.Ingredients.at(-1)![1] = name;
    expect(await load(workbook(hostile))).toMatchObject({ ok: true });
    expect((await one<{ name: string }>("SELECT name FROM ingredients WHERE key = 'chicken'")).name).toBe(name);
    expect((await one<{ n: number }>("SELECT count(*) AS n FROM users")).n).toBeGreaterThan(0);
  });
});

describe("replace", () => {
  test("shows what would go", async () => {
    await inUse();
    expect(await importPreview(getDb(env), owner)).toEqual({ dishes: 2, mealSizes: 6, orders: 1, paidOrders: 0, menuWeeks: 1, openLinks: 0 });
  });

  test("removes the old catalogue, orders and menus, and nothing of another kitchen", async () => {
    await inUse();
    const other = await insertOrg();
    await inUse(other, "b");
    const otherBefore = await counts(other);
    await run("UPDATE kitchen_settings SET data = json_patch(data, ?) WHERE organization_id = ?", JSON.stringify({ packagingPerDay: 99, menuCycleDays: 7 }), TEST_ORG);
    await run("UPDATE meal_times SET label = 'Brunch' WHERE organization_id = ? AND key = 'breakfast'", TEST_ORG);
    const planIds = () => env.DB.prepare("SELECT id, key FROM plans WHERE organization_id = ? ORDER BY key").bind(TEST_ORG).all();
    const plans = (await planIds()).results;

    expect(await load(GOOD, true)).toMatchObject({ ok: true, counts: { dishes: 2 } });

    expect(await counts()).toMatchObject({
      orders: 0, payments: 0, deliveries: 0, order_activity: 0, meal_selections: 0, menu_weeks: 0, menu_items: 0,
      inquiries: 1, tickets: 1, wallet_entries: 1, coin_entries: 1, referrals: 1, customers: 2, discounts: 1,
      dishes: 2, recipe_lines: 3, meal_sizes: 6, meal_size_items: 30, meal_times: 5, dish_categories: 5, ingredients: 2, plans: 2, duration_packages: 3,
    });
    expect(await counts(other)).toEqual(otherBefore);
    for (const table of ["inquiries", "tickets", "wallet_entries", "referrals"])
      expect(await one(`SELECT order_id FROM ${table} WHERE organization_id = '${TEST_ORG}'`)).toEqual({ order_id: null });
    expect((await planIds()).results).toEqual(plans);
    const settings = JSON.parse((await one<{ data: string }>(`SELECT data FROM kitchen_settings WHERE organization_id = '${TEST_ORG}'`)).data);
    // The fixture calendar is one day long.
    expect(settings).toMatchObject({ packagingPerDay: 4.5, cycleStart: expect.any(String), menuCycleDays: 1 });
    expect(await one("SELECT label FROM meal_times WHERE organization_id = 'org_test' AND key = 'breakfast'")).toEqual({ label: "Breakfast" });
    const mail = await env.DB.prepare("SELECT event, status FROM relay_outbox WHERE organization_id = ? ORDER BY event").bind(TEST_ORG).all();
    expect(mail.results).toEqual([{ event: "order_cancelled", status: "pending" }, { event: "order_created", status: "suppressed" }]);
    const audit = await one<{ data: string }>(`SELECT data FROM audit_log WHERE organization_id = '${TEST_ORG}' AND action = 'catalogue.reimport' AND actor_id = '${userId}'`);
    expect(JSON.parse(audit.data)).toMatchObject({ imported: { dishes: 2 }, removed: { orders: 1, dishes: 2, menuWeeks: 1 } });
  });

  test.each([
    ["paid", "paid", 0],
    ["partly paid", "partial", 0],
    ["fully refunded", "refunded", 1000],
    ["paid, status not yet recomputed", "unpaid", 0],
  ])("an order that is %s is never removed", async (_, paymentStatus, refunded) => {
    await inUse();
    await pay(TEST_ORG, "a", "paid", { refunded, method: "cash" });
    await run("UPDATE orders SET payment_status = ?", paymentStatus);
    const before = await counts();
    expect(await load(GOOD, true)).toEqual({ ok: false, code: "has_paid_orders" });
    expect(await counts()).toEqual(before);
    expect((await importPreview(getDb(env), owner))!.paidOrders).toBe(1);
  });

  test("an order marked paid with no payment row still counts", async () => {
    await inUse();
    await run("UPDATE orders SET payment_status = 'partial'");
    expect(await load(GOOD, true)).toEqual({ ok: false, code: "has_paid_orders" });
  });

  const hour = 3_600_000;
  const link = (status: string, expiresIn: number | null, session: string | null = "cs_a") =>
    pay(TEST_ORG, "a", status, { session, expires: expiresIn === null ? null : Date.now() + expiresIn });

  test.each([
    ["open", "pending", hour],
    ["expired an hour ago", "pending", -hour],
    ["cancelled, which Stripe may already have been paid through", "cancelled", hour],
    ["expired just under three days ago", "cancelled", -72 * hour + 60_000],
    ["of unknown expiry", "cancelled", null],
  ])("waits for a card link that is %s", async (_, status, expiresIn) => {
    await inUse();
    await run("DELETE FROM payments");
    await link(status, expiresIn);
    const before = await counts();
    expect(await load(GOOD, true)).toEqual({ ok: false, code: "open_payment_link" });
    expect(await counts()).toEqual(before);
    expect((await importPreview(getDb(env), owner))!.openLinks).toBe(1);
  });

  test.each([
    ["expired over three days ago", -72 * hour - 60_000, "cs_a"],
    ["a card try that never reached Stripe", -60_000, null],
  ])("does not wait for a card link %s", async (_, expiresIn, session) => {
    await inUse();
    await run("DELETE FROM payments");
    await link("pending", expiresIn, session);
    expect(await load(GOOD, true)).toMatchObject({ ok: true });
  });

  test("waits while a card is being charged", async () => {
    await inUse();
    await run("DELETE FROM payments");
    await link("pending", 60_000, null);
    expect(await load(GOOD, true)).toEqual({ ok: false, code: "open_payment_link" });
  });

  test("another kitchen's money and card links do not block", async () => {
    await inUse();
    const other = await insertOrg();
    await inUse(other, "b");
    await pay(other, "b", "paid", { session: "cs_paid_b" });
    await pay(other, "b", "pending", { session: "cs_open_b", expires: Date.now() + hour });
    await run("UPDATE orders SET payment_status = 'paid' WHERE organization_id = ?", other);
    expect(await load(GOOD, true)).toMatchObject({ ok: true });
  });

  test("a card link that turns up during the upload stops the delete", async () => {
    await inUse();
    await run("DELETE FROM payments");
    const batch = env.DB.batch.bind(env.DB);
    const spy = vi.spyOn(env.DB, "batch").mockImplementationOnce(async (statements) => {
      await link("cancelled", -hour);
      return batch(statements);
    });
    expect(await load(GOOD, true)).toEqual({ ok: false, code: "open_payment_link" });
    expect(spy).toHaveBeenCalledOnce();
    spy.mockRestore();
    expect(await counts()).toMatchObject({ orders: 1, payments: 1, dishes: 2 });
  });

  test("a payment that lands during the upload stops the delete", async () => {
    await inUse();
    const batch = env.DB.batch.bind(env.DB);
    const spy = vi.spyOn(env.DB, "batch").mockImplementationOnce(async (statements) => {
      await pay(TEST_ORG, "a", "paid");
      return batch(statements);
    });
    expect(await load(GOOD, true)).toEqual({ ok: false, code: "has_paid_orders" });
    expect(spy).toHaveBeenCalledOnce();
    spy.mockRestore();
    expect(await counts()).toMatchObject({ orders: 1, deliveries: 1, menu_weeks: 1, dishes: 2 });
  });

  test("a recipe line that names an unknown ingredient keeps the old data", async () => {
    await inUse();
    const broken = structuredClone(sheets);
    // Column 8 is "Ing key". The line drops out of its join, so this fails inside the batch, after the deletes.
    broken["Recipe Lines"].at(-1)![8] = "no_such_ingredient";
    const before = await counts();
    expect(await load(workbook(broken), true)).toMatchObject({ ok: false, code: "bad_workbook" });
    expect(await counts()).toEqual(before);
    expect(await one("SELECT order_id FROM tickets")).toEqual({ order_id: "ord_a" });
  });

  test("a repeated dish keeps the old data", async () => {
    await inUse();
    const broken = structuredClone(sheets);
    broken["Master Meal Sheet"].push([...broken["Master Meal Sheet"].at(-1)!]);
    const before = await counts();
    expect(await load(workbook(broken), true)).toMatchObject({ ok: false, code: "bad_workbook" });
    expect(await counts()).toEqual(before);
  });

  test("a workbook with headers and no rows keeps the old data", async () => {
    await inUse();
    const empty = structuredClone(sheets);
    for (const name of ["Master Meal Sheet", "Recipe Lines"]) empty[name] = empty[name].slice(0, 1);
    const before = await counts();
    expect(await load(workbook(empty), true)).toMatchObject({ ok: false, code: "bad_workbook" });
    expect(await counts()).toEqual(before);
  });
});

describe("portion sizes", () => {
  const all = async (query: string) => (await env.DB.prepare(query).all()).results;
  const portions = () => all(`SELECT key, name, scale, sort_order FROM portion_sizes WHERE organization_id = '${TEST_ORG}' ORDER BY sort_order`);
  const ticked = () =>
    all(`SELECT s.size_key FROM plan_sizes s JOIN plans p ON p.id = s.plan_id
         WHERE p.organization_id = '${TEST_ORG}' AND p.key = 'balanced' ORDER BY s.size_key`);
  const tiers = async (plan: string) =>
    (await all(`SELECT m.tier FROM meal_sizes m JOIN plans p ON p.id = m.plan_id WHERE p.organization_id = '${TEST_ORG}' AND p.key = '${plan}' ORDER BY m.tier`)).map((r) => r.tier);

  test("an import seeds three portion sizes and ticks them on each plan, without reading the typed targets", async () => {
    await load(GOOD);
    expect(await portions()).toEqual([
      { key: "small", name: "Small", scale: 85, sort_order: 0 },
      { key: "medium", name: "Medium", scale: 100, sort_order: 1 },
      { key: "large", name: "Large", scale: 115, sort_order: 2 },
    ]);
    expect(await ticked()).toEqual([{ size_key: "large" }, { size_key: "medium" }, { size_key: "small" }]);
  });

  test("a reimport keeps renamed sizes and builds meal sizes only for offered sizes", async () => {
    await load(GOOD);
    await run("UPDATE portion_sizes SET name = 'Petite', scale = 80 WHERE organization_id = ? AND key = 'small'", TEST_ORG);
    await run("DELETE FROM plan_sizes WHERE size_key = 'large' AND plan_id = (SELECT id FROM plans WHERE organization_id = ? AND key = 'balanced')", TEST_ORG);
    expect(await load(GOOD, true)).toMatchObject({ ok: true });
    expect((await portions())[0]).toMatchObject({ key: "small", name: "Petite", scale: 80 });
    expect((await ticked()).map((r) => r.size_key)).toEqual(["medium", "small"]);
    expect(await tiers("balanced")).toEqual(["medium", "small"]);
    expect(await tiers("vegetarian")).toEqual(["large", "medium", "small"]);
  });
});

describe("the upload form", () => {
  const form = (fields: Record<string, string>, bytes: Uint8Array = GOOD) => {
    const data = new FormData();
    data.set("file", new File([bytes as Uint8Array<ArrayBuffer>], "kitchen.xlsx"));
    for (const [k, v] of Object.entries(fields)) data.set(k, v);
    return data;
  };
  const send = (data: unknown) => importFromForm(getDb(env), owner, data);

  test("replace needs the word typed exactly", async () => {
    await inUse();
    const before = await counts();
    const none: Record<string, string>[] = [{ replace: "true" }, { replace: "true", confirm: "reimport" }];
    for (const fields of none) expect(await send(form(fields))).toEqual({ ok: false, code: "not_confirmed" });
    expect(await counts()).toEqual(before);
    expect(await send(form({ replace: "true", confirm: "REIMPORT" }))).toMatchObject({ ok: true });
  });

  test("without replace it never deletes", async () => {
    await inUse();
    expect(await send(form({ confirm: "REIMPORT" }))).toEqual({ ok: false, code: "has_data" });
  });

  test("refuses no file and a file over 5 MB", async () => {
    expect(await send(new FormData())).toMatchObject({ ok: false, code: "bad_workbook" });
    expect(await send({ file: "x" })).toMatchObject({ ok: false, code: "bad_workbook" });
    expect(await send(form({}, new Uint8Array(5_000_001)))).toMatchObject({ ok: false, code: "bad_workbook" });
  });
});
