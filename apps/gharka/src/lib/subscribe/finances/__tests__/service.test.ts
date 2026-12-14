import { env } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import { insertOrg, orgStmt, TEST_ORG } from "../../../../../test/helpers";
import { applyMigrations } from "../../../../../test/migrate";
import { getDb } from "../../../../db/client";
import { myFinances } from "../service";

const NOW = Date.parse("2026-12-08T06:00:00Z");
let otherOrg = "";

const customer = (id: string, org: string) =>
  env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name) values (?, ?, ?, ?, ?)").bind(id, NOW, NOW, org, id);
const order = (id: string, org: string, customerId: string, paymentStatus = "paid") =>
  env.DB.prepare(`insert into orders (id, created_at, updated_at, organization_id, customer_id, plan_key, tier, days, start_date, price_per_day, total, discount, coin_discount, vat_bps, payment_status, notes)
    values (?, ?, ?, ?, ?, 'balanced', 'M', 6, '2026-12-09', 9000, 52500, 1000, 500, 500, ?, 'staff only')`).bind(id, NOW, NOW, org, customerId, paymentStatus);
const payment = (id: string, org: string, orderId: string, customerId: string, amount: number, over: { refunded?: number; status?: string } = {}) =>
  env.DB.prepare(`insert into payments (id, created_at, created_by, updated_at, organization_id, order_id, customer_id, method, status, amount, refunded, paid_at, reference, note, checkout_url, intent_id)
    values (?, ?, 'usr_staff', ?, ?, ?, ?, 'cash', ?, ?, ?, ?, 'secret-ref', 'secret-note', 'https://secret', ?)`)
    .bind(id, NOW, NOW + 1000, org, orderId, customerId, over.status ?? "paid", amount, over.refunded ?? 0, NOW, `secret_${id}`);

beforeAll(async () => {
  await applyMigrations();
  await orgStmt().run();
  otherOrg = await insertOrg();
  await env.DB.batch([
    customer("cus_a", TEST_ORG),
    customer("cus_b", TEST_ORG),
    order("ord_a", TEST_ORG, "cus_a"),
    order("ord_b", TEST_ORG, "cus_b"),
    // Same customer id under another kitchen: the organisation filter alone must keep it out.
    order("ord_other", otherOrg, "cus_a"),
    payment("pay_a", TEST_ORG, "ord_a", "cus_a", 52500, { refunded: 2500 }),
    payment("pay_a_link", TEST_ORG, "ord_a", "cus_a", 100, { status: "pending" }),
    payment("pay_b", TEST_ORG, "ord_b", "cus_b", 52500),
    payment("pay_other", otherOrg, "ord_other", "cus_a", 52500),
  ]);
});

test("a customer sees their own bills and money, never another customer's or kitchen's", async () => {
  const mine = await myFinances(getDb(env), TEST_ORG, "cus_a");
  expect(mine.bills.map((b) => b.id)).toEqual(["ord_a"]);
  expect(mine.transactions.map((t) => [t.id, t.kind, t.amountAed])).toEqual([
    ["pay_a_refund", "refund", 25],
    ["pay_a", "payment", 525],
  ]);
  expect(mine).toMatchObject({ spentAed: 500, savedAed: 15 });
  expect(mine.bills[0]).toMatchObject({ totalAed: 525, paidAed: 500, monthPaidAed: 500, coinDiscountAed: 5, vat: "Includes 5% VAT (AED 25)" });
  expect(JSON.stringify(mine)).not.toMatch(/secret|staff|ord_b|pay_b|ord_other|pay_other/);

  const theirs = await myFinances(getDb(env), TEST_ORG, "cus_b");
  expect(theirs.bills.map((b) => b.id)).toEqual(["ord_b"]);
  expect(theirs.transactions.map((t) => t.id)).toEqual(["pay_b"]);
});
