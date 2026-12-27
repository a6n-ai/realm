import { env } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import { at, customer, order, run, seedOrg } from "../../../../test/analytics-seed";
import { TEST_ORG } from "../../../../test/helpers";
import { getDb } from "../../../db/client";
import { complaintsReport } from "../complaints";
import { parseScope } from "../scope";

const now = at("2026-12-31T23:00:00");
const scope = parseScope({ from: "2026-12-01", to: "2026-12-31" }, now);
const OTHER = "org_other";
const ALL = ["ticket:read", "customer:read", "order:read"] as const;

async function ticket(id: string, customerId: string, created: number, over: Record<string, string | number | null> = {}, org = TEST_ORG) {
  const row: Record<string, string | number | null> = { id, created_at: created, updated_at: created, organization_id: org, customer_id: customerId, subject: id, category: "delivery", last_message_at: created, ...over };
  const keys = Object.keys(row);
  await run(`insert into tickets (${keys.join(",")}) values (${keys.map(() => "?").join(",")})`, ...Object.values(row));
}

beforeAll(async () => {
  await seedOrg();
  await run("insert into organizations (id, name, slug, created_at) values (?, 'Other', 'other', 1)", OTHER);
  await customer("cus_a");
  await customer("cus_b");
  await customer("cus_x", OTHER);
  await run("insert into customer_addresses (id, created_at, updated_at, organization_id, customer_id, building, area, emirate) values ('adr_a', 1, 1, ?, 'cus_a', 'B1', 'Marina', 'Dubai')", TEST_ORG);
  await run("insert into plans (id, created_at, updated_at, organization_id, key, name) values ('pln_b', 1, 1, ?, 'balanced', 'Balanced')", TEST_ORG);
  await order("ord_a", "cus_a", at("2026-12-01T10:00:00"), 10000, { address_id: "adr_a" });
  for (const [id, date, status] of [["d1", "2026-12-02", "scheduled"], ["d2", "2026-12-03", "scheduled"], ["d3", "2026-12-04", "paused"]]) {
    await run("insert into deliveries (id, created_at, updated_at, organization_id, order_id, date, status, cutoff_at) values (?, 1, 1, ?, 'ord_a', ?, ?, 1)", id, TEST_ORG, date, status);
  }
  const t = at("2026-12-10T10:00:00");
  await ticket("t1", "cus_a", t, { order_id: "ord_a", subcategory: "late_delivery", priority: "urgent" });
  await ticket("t2", "cus_a", t, { status: "resolved", closed_at: t + 2 * 3_600_000, subcategory: "late_delivery" });
  await ticket("t3", "cus_b", at("2026-12-31T22:00:00"), { category: "billing" });
  await ticket("t4", "cus_b", t, { category: "feedback" });
  await ticket("tx", "cus_x", t, {}, OTHER);
  await run("insert into ticket_messages (id, created_at, organization_id, ticket_id, author_type, body) values ('m1', ?, ?, 't3', 'staff', 'hi')", t, TEST_ORG);
});

test("complaints leave feedback out, except in the category breakdown", async () => {
  const r = await complaintsReport(getDb(env), TEST_ORG, scope, ALL, now);
  expect(r).toMatchObject({ total: 3, open: 2, resolved: 1, resolutionRate: 33.3, avgHours: 2, urgent: 1, deliveries: 2, perHundred: 150 });
  expect(r.attention).toEqual({ urgent: 1, overdue: 1, unanswered: 1, repeatCustomers: 1 });
  expect(r.days).toHaveLength(31);
  expect(r.days.find((d) => d.day === "2026-12-10")!.n).toBe(2);
  expect(r.categories).toContainEqual({ key: "feedback", label: "Feedback & Suggestions", n: 1, muted: true });
  expect(r.subcategories[0]).toEqual({ label: "Late delivery · Delivery", n: 2, category: "delivery" });
  expect(r.statuses).toEqual([{ key: "new", label: "New", n: 1 }, { key: "open", label: "Open", n: 1 }, { key: "resolved", label: "Resolved", n: 1 }]);
  expect(r.plans).toEqual([{ label: "Not linked to an order", n: 2, linked: false }, { label: "Balanced", n: 1, linked: true }]);
  expect(r.areas).toEqual([{ label: "Not linked to an address", n: 2, linked: false }, { label: "Marina, Dubai", n: 1, linked: true }]);
  expect(r.repeats).toEqual([expect.objectContaining({ id: "cus_a", name: "cus_a", n: 2, topCategory: "Delivery" })]);
});

test("category, sub-category, status and priority filters apply", async () => {
  const run1 = (extra: object) => complaintsReport(getDb(env), TEST_ORG, { ...scope, ...extra }, ALL, now);
  expect((await run1({ category: "billing" })).total).toBe(1);
  expect((await run1({ subcategory: "late_delivery" })).total).toBe(2);
  expect((await run1({ status: "resolved" })).total).toBe(1);
  expect((await run1({ priority: "urgent" })).total).toBe(1);
});

test("customer and order data are not queried without their permissions", async () => {
  const r = await complaintsReport(getDb(env), TEST_ORG, scope, ["ticket:read"], now);
  expect(r).toMatchObject({ total: 3, areas: null, repeats: null, plans: null, deliveries: null, perHundred: null });
});

test("an empty range has no NaN", async () => {
  const r = await complaintsReport(getDb(env), TEST_ORG, parseScope({ from: "2025-01-01", to: "2025-01-31" }, now), ALL, now);
  expect(r).toMatchObject({ total: 0, resolutionRate: null, avgHours: null, perHundred: null, subcategories: [], statuses: [], repeats: [] });
});
