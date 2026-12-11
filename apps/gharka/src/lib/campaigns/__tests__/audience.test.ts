import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { orgStmt, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { resolveAudience } from "../audience";

const T = Date.parse("2026-12-01T06:00:00Z");
const db = () => getDb(env);
const page = (audience: string | null = "active_customers", cursor: string | null = null, limit = 500) =>
  resolveAudience(db(), { type: "audience.page", audience, cursor, limit });

const customer = (id: string, name: string, email: string | null, org = TEST_ORG) =>
  env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name, email) values (?, ?, ?, ?, ?, ?)").bind(id, T, T, org, name, email);
const order = (id: string, customerId: string, status = "active") =>
  env.DB.prepare(`insert into orders (id, created_at, updated_at, organization_id, customer_id, plan_key, tier, days, start_date, price_per_day, total, status)
    values (?, ?, ?, ?, ?, 'balanced', 'M', 6, '2026-12-09', 9000, 54000, ?)`).bind(id, T, T, TEST_ORG, customerId, status);
const payment = (id: string, orderId: string, customerId: string, paidAt: number, status = "paid") =>
  env.DB.prepare(`insert into payments (id, created_at, updated_at, organization_id, order_id, customer_id, method, status, amount, paid_at)
    values (?, ?, ?, ?, ?, ?, 'cash', ?, 54000, ?)`).bind(id, T, T, TEST_ORG, orderId, customerId, status, paidAt);

beforeAll(applyMigrations);

beforeEach(async () => {
  await env.DB.batch([
    ...["relay_outbox", "payments", "order_activity", "deliveries", "orders", "customers"].map((t) => env.DB.prepare(`delete from ${t}`)),
    env.DB.prepare("delete from organizations where id <> ?").bind(TEST_ORG),
    orgStmt(),
  ]);
});

test("an active customer with an email and a payment is a recipient, consent dated from the latest payment", async () => {
  await env.DB.batch([customer("cus_a", "Asha Rao", "asha@x.io"), order("ord_a", "cus_a"), payment("pay_1", "ord_a", "cus_a", T), payment("pay_2", "ord_a", "cus_a", T + 5000)]);
  expect(await page()).toEqual({ recipients: [{ email: "asha@x.io", firstName: "Asha", lastName: "Rao", consent: "implied", consentAt: T + 5000 }], nextCursor: null });
});

test("no email, no running order, no paid payment or another kitchen: not a recipient", async () => {
  await env.DB.batch([
    customer("cus_1", "No Email", null), order("ord_1", "cus_1"), payment("pay_1", "ord_1", "cus_1", T),
    customer("cus_2", "Cancelled", "c@x.io"), order("ord_2", "cus_2", "cancelled"), payment("pay_2", "ord_2", "cus_2", T),
    customer("cus_3", "Unpaid", "u@x.io"), order("ord_3", "cus_3"), payment("pay_3", "ord_3", "cus_3", T, "pending"),
  ]);
  expect((await page()).recipients).toEqual([]);
});

test("pages follow the customer id and end with a null cursor", async () => {
  await env.DB.batch(["a", "b", "c"].flatMap((k) => [customer(`cus_${k}`, `Cust ${k}`, `${k}@x.io`), order(`ord_${k}`, `cus_${k}`), payment(`pay_${k}`, `ord_${k}`, `cus_${k}`, T)]));
  const first = await page("active_customers", null, 2);
  expect(first.recipients.map((r) => r.email)).toEqual(["a@x.io", "b@x.io"]);
  expect(first.nextCursor).toBe("cus_b");
  const last = await page("active_customers", first.nextCursor, 2);
  expect(last).toMatchObject({ recipients: [{ email: "c@x.io" }], nextCursor: null });
});

test("a fully refunded payment is no consent; a part refund still is", async () => {
  await env.DB.batch([
    customer("cus_a", "Full", "full@x.io"), order("ord_a", "cus_a"), payment("pay_a", "ord_a", "cus_a", T),
    customer("cus_b", "Part", "part@x.io"), order("ord_b", "cus_b"), payment("pay_b", "ord_b", "cus_b", T),
    env.DB.prepare("update payments set refunded = amount where id = 'pay_a'"),
    env.DB.prepare("update payments set refunded = 1000 where id = 'pay_b'"),
  ]);
  expect((await page()).recipients.map((r) => r.email)).toEqual(["part@x.io"]);
});

test("only an audience.page request is answered", async () => {
  await env.DB.batch([customer("cus_a", "Asha", "asha@x.io"), order("ord_a", "cus_a"), payment("pay_1", "ord_a", "cus_a", T)]);
  expect(await resolveAudience(db(), { type: "something.else", audience: "active_customers", cursor: null, limit: 10 })).toEqual({ recipients: [], nextCursor: null });
});

test("an audience Gharka does not know is empty, and so is a second kitchen sharing the app", async () => {
  await env.DB.batch([customer("cus_a", "Asha", "asha@x.io"), order("ord_a", "cus_a"), payment("pay_1", "ord_a", "cus_a", T)]);
  expect(await page("something_else")).toEqual({ recipients: [], nextCursor: null });
  expect(await page(null)).toEqual({ recipients: [], nextCursor: null });
  await env.DB.prepare("insert into organizations (id, name, slug, created_at) values ('org_second', 'Second', 'second', ?)").bind(T).run();
  expect(await page()).toEqual({ recipients: [], nextCursor: null });
});
