import { env } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import { at, customer, order, payment, run, seedOrg } from "../../../../test/analytics-seed";
import { addMember, TEST_ORG } from "../../../../test/helpers";
import { getDb } from "../../../db/client";
import { employeesReport } from "../employees";
import { parseScope } from "../scope";

const scope = parseScope({ from: "2026-12-01", to: "2026-12-31" }, at("2026-12-31T23:00:00"));
const OTHER = "org_other";
const ALL = ["payment:read", "inquiry:read", "ticket:read"] as const;
const t = at("2026-12-10T10:00:00");

const user = (id: string, name: string) => run("insert into users (id, name, email, created_at, updated_at) values (?, ?, ?, 1, 1)", id, name, `${id}@x.test`);
const action = (id: string, by: string, orderId: string, org = TEST_ORG) =>
  run("insert into order_activity (id, created_at, created_by, organization_id, order_id, type) values (?, ?, ?, ?, ?, 'created')", id, t, by, org, orderId);
const inquiry = (id: string, owner: string, stage: string) =>
  run("insert into inquiries (id, created_at, updated_at, organization_id, owner_id, stage) values (?, ?, ?, ?, ?, ?)", id, t, t, TEST_ORG, owner, stage);

beforeAll(async () => {
  await seedOrg();
  await run("insert into organizations (id, name, slug, created_at) values (?, 'Other', 'other', 1)", OTHER);
  await user("usr_a", "Asha");
  await user("usr_b", "Bilal");
  await user("usr_c", "A customer");
  await addMember("usr_a", TEST_ORG);
  await addMember("usr_b", TEST_ORG);
  await customer("cus_a");
  await customer("cus_b");
  await customer("cus_x", OTHER);
  await order("ord_1", "cus_a", t, 10500, { owner_id: "usr_a" });
  await order("ord_2", "cus_a", t + 1000, 10500, { owner_id: "usr_a" });
  await order("ord_3", "cus_b", t, 21000);
  await order("ord_x", "cus_x", t, 99900, {}, OTHER);
  await payment("p1", "ord_1", "cus_a", 10500, t);
  await payment("p3", "ord_3", "cus_b", 21000, t);
  await payment("px", "ord_x", "cus_x", 99900, t, {}, OTHER);
  await action("a1", "usr_b", "ord_1");
  await action("a2", "usr_b", "ord_2");
  await action("a3", "usr_c", "ord_3");
  await inquiry("i1", "usr_b", "converted");
  await inquiry("i2", "usr_b", "lost");
  await run("insert into tickets (id, created_at, updated_at, organization_id, customer_id, subject, category, status, owner_id, last_message_at, closed_at) values ('tk', ?, ?, ?, 'cus_a', 's', 'delivery', 'resolved', 'usr_a', ?, ?)", t, t, TEST_ORG, t, t + 3 * 3_600_000);
});

test("one row per rep: owned money and orders, renewals, leads, tickets, actions", async () => {
  const r = await employeesReport(getDb(env), TEST_ORG, scope, ALL);
  expect(r.unassigned).toBe(200);
  expect(r.rows).toEqual([
    { id: "usr_a", name: "Asha", revenue: 100, orders: 2, renewals: 1, renewalRate: 50, actions: 0, leadsWorked: 0, leadsConverted: 0, ticketsResolved: 1, avgHours: 3 },
    // The customer who logged an action is not a rep.
    { id: "usr_b", name: "Bilal", revenue: 0, orders: 0, renewals: 0, renewalRate: null, actions: 2, leadsWorked: 2, leadsConverted: 1, ticketsResolved: 0, avgHours: null },
  ]);
  expect(r).toMatchObject({ revenue: 100, leads: { worked: 2, converted: 1, rate: 50 }, tickets: { resolved: 1, avgHours: 3 } });
});

test("leads and tickets are null without their permissions", async () => {
  const r = await employeesReport(getDb(env), TEST_ORG, scope, ["payment:read"]);
  expect(r.leads).toBeNull();
  expect(r.tickets).toBeNull();
  expect(r.rows.map((x) => [x.name, x.leadsWorked, x.ticketsResolved])).toEqual([["Asha", null, null], ["Bilal", null, null]]);
});

test("an empty range has no rows and no NaN", async () => {
  const r = await employeesReport(getDb(env), TEST_ORG, parseScope({ from: "2025-01-01", to: "2025-01-31" }, at("2026-12-31T00:00:00")), ALL);
  expect(r).toMatchObject({ rows: [], revenue: 0, unassigned: 0, leads: { rate: null }, tickets: { avgHours: null } });
});
