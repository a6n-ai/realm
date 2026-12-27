import { beforeAll, expect, test } from "vitest";
import { at, customer, order, payment, run, seedOrg } from "../../../../test/analytics-seed";
import { env } from "cloudflare:test";
import { TEST_ORG } from "../../../../test/helpers";
import { getDb } from "../../../db/client";
import { overviewReport } from "../overview";
import { revenueReport } from "../revenue";
import { parseScope } from "../scope";

const scope = parseScope({ from: "2026-12-01", to: "2026-12-31" }, at("2026-12-31T23:59:00"));
const OTHER = "org_other";

beforeAll(async () => {
  await seedOrg();
  await run("insert into organizations (id, name, slug, created_at) values (?, 'Other', 'other', 1)", OTHER);
  await customer("cus_a");
  await customer("cus_x", OTHER);
  await order("ord_1", "cus_a", at("2026-11-01T10:00:00"), 10000);
  await order("ord_2", "cus_a", at("2026-12-02T10:00:00"), 10500, { discount: 500 });
  await order("ord_x", "cus_x", at("2026-12-02T10:00:00"), 99900, {}, OTHER);
  await payment("pay_1", "ord_1", "cus_a", 10000, at("2026-12-31T23:59:00"));
  await payment("pay_2", "ord_2", "cus_a", 10500, at("2026-12-03T09:00:00"));
  await payment("pay_full_refund", "ord_2", "cus_a", 5000, at("2026-12-04T09:00:00"), { refunded: 5000 });
  await payment("pay_x", "ord_x", "cus_x", 99900, at("2026-12-03T09:00:00"), {}, OTHER);
});

test("revenue is ex VAT, less refunds, on the Dubai day, for this kitchen only", async () => {
  const r = await revenueReport(getDb(env), TEST_ORG, scope);
  expect(r).toMatchObject({ net: 195.24, gross: 255, refunds: 50, collected: 205, tax: 9.76, orders: 2, discounts: 5 });
  expect(r.days.find((d) => d.day === "2026-12-31")!.net).toBe(95.24);
  expect(r.days.find((d) => d.day === "2026-12-04")!.net).toBe(0);
  expect(r.days).toHaveLength(31);
});

test("a later order by the same customer counts as a renewal", async () => {
  const o = await overviewReport(getDb(env), TEST_ORG, scope);
  expect(o.mix).toEqual([{ label: "New customers", value: 95.24 }, { label: "Renewals", value: 100 }]);
});

test("an empty range has no NaN", async () => {
  const r = await revenueReport(getDb(env), TEST_ORG, parseScope({ from: "2025-01-01", to: "2025-01-31" }, at("2026-12-31T00:00:00")));
  expect(r).toMatchObject({ net: 0, avgOrder: null, discountRate: null });
});

test("customer names are left out unless the viewer may read them", async () => {
  await order("ord_short", "cus_a", at("2026-12-05T10:00:00"), 7000);
  expect((await revenueReport(getDb(env), TEST_ORG, scope)).mismatched).toEqual([]);
  expect((await revenueReport(getDb(env), TEST_ORG, scope, { names: true })).mismatched).toMatchObject([{ id: "ord_short", name: "cus_a", total: 70, paid: 0 }]);
});

test("expired links are not owed, and a discount counts once, with the first payment", async () => {
  await order("ord_half", "cus_a", at("2026-11-20T10:00:00"), 9000, { discount: 1000 });
  await payment("pay_nov", "ord_half", "cus_a", 4500, at("2026-11-20T11:00:00"));
  await payment("pay_dec", "ord_half", "cus_a", 4500, at("2026-12-20T11:00:00"));
  await payment("pay_dead", "ord_half", "cus_a", 50000, at("2026-12-21T11:00:00"), { status: "pending" });
  await run("update payments set expires_at = 1 where id = 'pay_dead'");
  const r = await revenueReport(getDb(env), TEST_ORG, scope);
  expect(r).toMatchObject({ pending: 0, pendingCount: 0, discounts: 5 });
  expect(r.statuses.some((s) => s.key === "pending")).toBe(false);
});
