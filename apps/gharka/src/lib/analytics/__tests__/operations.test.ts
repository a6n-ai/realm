import { env } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import { at, customer, order, run, seedOrg } from "../../../../test/analytics-seed";
import { TEST_ORG } from "../../../../test/helpers";
import { getDb } from "../../../db/client";
import { operationsReport } from "../operations";
import { parseScope } from "../scope";

const scope = parseScope({ from: "2026-12-01", to: "2026-12-31" }, at("2026-12-31T23:59:00"));
const OTHER = "org_other";
const ALL = ["order:read", "customer:read"] as const;

const address = (id: string, customerId: string, area: string, org = TEST_ORG) =>
  run("insert into customer_addresses (id, created_at, updated_at, organization_id, customer_id, building, area, emirate) values (?, 1, 1, ?, ?, 'B1', ?, 'Dubai')", id, org, customerId, area);
const delivery = (id: string, orderId: string, date: string, status: string, org = TEST_ORG) =>
  run("insert into deliveries (id, created_at, updated_at, organization_id, order_id, date, status, cutoff_at) values (?, 1, 1, ?, ?, ?, ?, 1)", id, org, orderId, date, status);

beforeAll(async () => {
  await seedOrg();
  await run("insert into organizations (id, name, slug, created_at) values (?, 'Other', 'other', 1)", OTHER);
  await customer("cus_a");
  await customer("cus_b");
  await customer("cus_x", OTHER);
  await address("adr_a", "cus_a", "Marina");
  await address("adr_b", "cus_b", "marina");
  await order("ord_a", "cus_a", at("2026-12-01T10:00:00"), 10000, { address_id: "adr_a" });
  await order("ord_b", "cus_b", at("2026-12-01T10:00:00"), 10000, { address_id: "adr_b", plan_key: "other" });
  await order("ord_c", "cus_b", at("2026-12-01T10:00:00"), 10000);
  await order("ord_x", "cus_x", at("2026-12-01T10:00:00"), 10000, {}, OTHER);
  await delivery("d1", "ord_a", "2026-12-02", "scheduled");
  await delivery("d2", "ord_b", "2026-12-02", "scheduled");
  await delivery("d3", "ord_c", "2026-12-03", "paused");
  await delivery("d4", "ord_a", "2026-12-04", "cancelled");
  await delivery("d5", "ord_a", "2027-01-04", "scheduled");
  await delivery("dx", "ord_x", "2026-12-02", "scheduled", OTHER);
});

test("deliveries by status and day, and stops per area, for this kitchen", async () => {
  const r = await operationsReport(getDb(env), TEST_ORG, scope, ALL);
  expect(r).toMatchObject({ total: 4, scheduled: 2, paused: 1, cancelled: 1, pausedShare: 25 });
  expect(r.days).toHaveLength(31);
  expect(r.days[1]).toEqual({ day: "2026-12-02", scheduled: 2, paused: 0, cancelled: 0, total: 2 });
  // Spelt two ways, one area; only scheduled days are stops.
  expect(r.areas).toEqual([{ label: "Marina, Dubai", n: 2 }]);
});

test("plan filter applies", async () => {
  const r = await operationsReport(getDb(env), TEST_ORG, { ...scope, plan: "other" }, ALL);
  expect(r).toMatchObject({ total: 1, scheduled: 1 });
});

test("areas are not queried without customer:read", async () => {
  const r = await operationsReport(getDb(env), TEST_ORG, scope, ["order:read"]);
  expect(r.areas).toBeNull();
});

test("an empty range has no NaN", async () => {
  const r = await operationsReport(getDb(env), TEST_ORG, parseScope({ from: "2025-01-01", to: "2025-01-31" }, at("2026-12-31T00:00:00")), ALL);
  expect(r).toMatchObject({ total: 0, pausedShare: null, areas: [] });
});
