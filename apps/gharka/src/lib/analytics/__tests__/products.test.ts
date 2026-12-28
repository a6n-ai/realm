import { env } from "cloudflare:test";
import { SQLiteSyncDialect } from "drizzle-orm/sqlite-core";
import { beforeAll, expect, test } from "vitest";
import { at, customer, order, payment, run, seedOrg } from "../../../../test/analytics-seed";
import { TEST_ORG } from "../../../../test/helpers";
import { type CrmDb, getDb } from "../../../db/client";
import { productsReport } from "../products";
import { parseScope } from "../scope";

const OTHER = "org_other";
const now = at("2026-12-27T12:00:00");
const scope = parseScope({ from: "2026-12-01", to: "2026-12-31" }, now);

async function catalogue(org: string, s: string) {
  await run("insert into plans (id, created_at, updated_at, organization_id, key, name, veg_only, sort_order) values (?, 0, 0, ?, 'balanced', 'Balanced', 0, 0)", `pln_b${s}`, org);
  await run("insert into plans (id, created_at, updated_at, organization_id, key, name, veg_only, sort_order) values (?, 0, 0, ?, 'veg', 'Veg', 1, 1)", `pln_v${s}`, org);
  await run("insert into portion_sizes (id, created_at, updated_at, organization_id, key, name, scale, sort_order) values (?, 0, 0, ?, 'medium', 'Medium', 100, 0)", `psz_m${s}`, org);
  const size = (id: string, plan: string, name: string, custom = 0) =>
    run("insert into meal_sizes (id, created_at, updated_at, organization_id, key, name, plan_id, tier, base_price, custom) values (?, 0, 0, ?, ?, ?, ?, 'medium', 100, ?)", `${id}${s}`, org, id, name, `${plan}${s}`, custom);
  await size("msz_b", "pln_b", "Balanced Medium");
  await size("msz_v", "pln_v", "Veg Medium");
  await run("insert into dish_categories (id, created_at, updated_at, organization_id, key, label) values (?, 0, 0, ?, 'lunch', 'Lunch')", `slt_l${s}`, org);
  await run("insert into dishes (id, created_at, updated_at, organization_id, code, cycle_day, slot, option, name, veg, category) values (?, 0, 0, ?, 'D1', 1, 'LN', 'V1', 'Dal', 1, 'lunch')", `dsh_d${s}`, org);
  await run("insert into menu_weeks (id, created_at, updated_at, organization_id, week_start, order_cutoff) values (?, 0, 0, ?, '2026-12-07', 0)", `mnw${s}`, org);
}
const delivery = (orderId: string, date: string, status = "scheduled", org = TEST_ORG) =>
  run("insert into deliveries (id, created_at, updated_at, organization_id, order_id, date, status, cutoff_at) values (?, 1, 1, ?, ?, ?, ?, 1)", `dlv_${orderId}_${date}`, org, orderId, date, status);
const pick = (id: string, orderId: string, day: string, s = "", org = TEST_ORG) =>
  run("insert into meal_selections (id, created_at, updated_at, organization_id, order_id, menu_week_id, day_of_week, category_id, person_index, dish_id) values (?, 0, 0, ?, ?, ?, ?, ?, 1, ?)", id, org, orderId, `mnw${s}`, day, `slt_l${s}`, `dsh_d${s}`);

beforeAll(async () => {
  await seedOrg();
  await run("insert into organizations (id, name, slug, created_at) values (?, 'Other', 'other', 1)", OTHER);
  await catalogue(TEST_ORG, "");
  await catalogue(OTHER, "_x");
  await customer("cus_a");
  await customer("cus_b");
  await customer("cus_x", OTHER);
  await order("o1", "cus_a", at("2026-12-02T10:00:00"), 10500, { meal_size_id: "msz_b", days: 6 });
  await order("o2", "cus_b", at("2026-12-03T10:00:00"), 21000, { meal_size_id: "msz_v", plan_key: "veg", days: 24 });
  await order("o3", "cus_b", at("2026-12-04T10:00:00"), 5000, { meal_size_id: "msz_b", status: "cancelled", payment_status: "unpaid" });
  await order("ox", "cus_x", at("2026-12-02T10:00:00"), 99900, { meal_size_id: "msz_b_x" }, OTHER);
  await payment("p1", "o1", "cus_a", 10500, at("2026-12-02T11:00:00"));
  await payment("p2", "o2", "cus_b", 21000, at("2026-12-03T11:00:00"), { method: "stripe" });
  await payment("px", "ox", "cus_x", 99900, at("2026-12-03T11:00:00"), {}, OTHER);
  await delivery("o1", "2026-12-07");
  await delivery("o1", "2026-12-08");
  await delivery("o1", "2026-12-09", "paused");
  await delivery("o1", "2026-12-30");
  await delivery("o2", "2026-12-07");
  await delivery("ox", "2026-12-07", "scheduled", OTHER);
  await pick("s1", "o1", "mon");
  await pick("s2", "o1", "tue");
  await pick("sx", "ox", "mon", "_x", OTHER);
});

test("counts and money for this kitchen; future and paused days are not delivered", async () => {
  const r = await productsReport(getDb(env), TEST_ORG, { ...scope, method: "cash" }, true);
  expect(r).toMatchObject({ tiffins: 3, picks: 2, pickers: 1, customers: 2, netPerTiffin: 100, topSize: "Veg Medium" });
  expect(r.sales).toEqual([
    { size: "Veg Medium", days: 24, orders: 1, revenue: 200 },
    { size: "Balanced Medium", days: 6, orders: 1, revenue: 100 },
  ]);
  expect(r.tiers).toEqual([{ key: "medium", tier: "Medium", paid: 300 }]);
  expect(r.tierByPlan).toEqual({ rows: ["Medium"], columns: ["Balanced", "Veg"], cells: [[100, 200]] });
  expect(r.trees.map((t) => t.value)).toEqual(["revenue", "tiffins"]);
  expect(r.diet.map((t) => [t.value, t.parts])).toEqual([
    ["revenue", [{ label: "Veg only", value: 200 }, { label: "Includes non-veg", value: 100 }]],
    ["tiffins", [{ label: "Veg only", value: 1 }, { label: "Includes non-veg", value: 2 }]],
  ]);
  expect(r.lengths).toEqual([{ days: 6, orders: 1, revenue: 100 }, { days: 24, orders: 1, revenue: 200 }]);
  expect(r.dishes).toEqual([{ dish: "Dal", category: "Lunch", n: 2 }]);
});

test("without payment:read: no amounts and no money query", async () => {
  const db = getDb(env);
  const seen: string[] = [];
  const spy = { all: (q: Parameters<CrmDb["all"]>[0]) => (seen.push(new SQLiteSyncDialect().sqlToQuery(q as never).sql), db.all(q)) } as unknown as CrmDb;
  const r = await productsReport(spy, TEST_ORG, scope, false);
  expect(seen.length).toBeGreaterThan(0);
  expect(seen.join(" ")).not.toContain("payments");
  expect(r).toMatchObject({ netPerTiffin: undefined, tiers: null, tierByPlan: null, topSize: "Balanced Medium" });
  expect(r.trees.map((t) => t.value)).toEqual(["tiffins"]);
  expect(r.diet.map((t) => t.value)).toEqual(["tiffins"]);
  expect(JSON.stringify(r)).not.toMatch(/revenue|paid|price|total/i);
});

test("an empty range has no NaN", async () => {
  const r = await productsReport(getDb(env), TEST_ORG, parseScope({ from: "2025-01-01", to: "2025-01-31" }, now), true);
  expect(r).toMatchObject({ tiffins: 0, picks: 0, netPerTiffin: null, topSize: null, sales: [], tiers: [], lengths: [], dishes: [] });
  expect(r.diet.every((d) => d.parts.length === 0)).toBe(true);
});
