import { env } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import { at, customer, order, run, seedOrg } from "../../../../test/analytics-seed";
import { TEST_ORG } from "../../../../test/helpers";
import { getDb } from "../../../db/client";
import { customersReport } from "../customers";
import { parseScope } from "../scope";

const OTHER = "org_other";
const now = at("2026-12-27T12:00:00");
const scope = parseScope({ from: "2026-12-01", to: "2026-12-31" }, now);

const address = (id: string, customerId: string, area: string, org = TEST_ORG) =>
  run("insert into customer_addresses (id, created_at, updated_at, organization_id, customer_id, building, area, emirate) values (?, 0, 0, ?, ?, 'B', ?, 'Dubai')", id, org, customerId, area);
const delivery = (orderId: string, date: string, status = "scheduled") =>
  run("insert into deliveries (id, created_at, updated_at, organization_id, order_id, date, status, cutoff_at) values (?, 1, 1, ?, ?, ?, ?, 1)", `dlv_${orderId}_${date}`, TEST_ORG, orderId, date, status);
const signedUp = async (id: string, when: string, org = TEST_ORG) => {
  await customer(id, org);
  await run("update customers set created_at = ? where id = ?", at(when), id);
};

beforeAll(async () => {
  await seedOrg();
  await run("insert into organizations (id, name, slug, created_at) values (?, 'Other', 'other', 1)", OTHER);
  await signedUp("cus_a", "2026-12-01T00:30:00");
  await signedUp("cus_b", "2026-12-31T23:59:00");
  await signedUp("cus_old", "2026-10-01T10:00:00");
  await signedUp("cus_x", "2026-12-05T10:00:00", OTHER);
  await address("ad_a", "cus_a", "Marina");
  await address("ad_b", "cus_b", "Marina");
  await address("ad_x", "cus_x", "Deira", OTHER);
  await order("o1", "cus_a", at("2026-12-02T10:00:00"), 100, { address_id: "ad_a" });
  await order("o2", "cus_b", at("2026-12-03T10:00:00"), 100, { address_id: "ad_b" });
  await order("o3", "cus_b", at("2026-12-04T10:00:00"), 100, { status: "cancelled" });
  // Booked earlier, still running in range.
  await order("o4", "cus_old", at("2026-10-02T10:00:00"), 100, { start_date: "2026-11-25" });
  await order("ox", "cus_x", at("2026-12-02T10:00:00"), 100, { address_id: "ad_x" }, OTHER);
  await delivery("o1", "2026-12-27", "paused");
  await delivery("o4", "2026-12-04");
});

test("customers, statuses, areas and signups for this kitchen", async () => {
  const r = await customersReport(getDb(env), TEST_ORG, scope, now);
  expect(r).toMatchObject({ customers: 2, active: 3, pausedToday: 1, cancelledOrders: 1, newCustomers: 2 });
  expect(r.statuses).toEqual([{ status: "active", n: 2 }, { status: "cancelled", n: 1 }]);
  expect(r.areas).toEqual([{ area: "Marina, Dubai", n: 2 }]);
  expect(r.signups).toHaveLength(31);
  expect(r.signups[0]).toEqual({ day: "2026-12-01", n: 1 });
  expect(r.signups.at(-1)).toEqual({ day: "2026-12-31", n: 1 });
});

test("a filter keeps only signups with a matching order, and an empty range is all zero", async () => {
  expect((await customersReport(getDb(env), TEST_ORG, { ...scope, area: "Dubai|Marina" }, now)).newCustomers).toBe(2);
  expect((await customersReport(getDb(env), TEST_ORG, { ...scope, plan: "none" }, now)).newCustomers).toBe(0);
  const empty = await customersReport(getDb(env), TEST_ORG, parseScope({ from: "2025-01-01", to: "2025-01-31" }, now), now);
  expect(empty).toMatchObject({ customers: 0, active: 0, cancelledOrders: 0, newCustomers: 0, statuses: [], areas: [] });
});
