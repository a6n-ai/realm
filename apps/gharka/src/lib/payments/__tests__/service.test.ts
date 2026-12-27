import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test, vi } from "vitest";
import { actorOf, orgStmt, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { createPaymentService } from "../service";

const NOW = Date.parse("2026-12-08T06:00:00Z");
const owner = actorOf("usr_o", "Olive", "owner");
const svc = (now = NOW) => createPaymentService(getDb(env), TEST_ORG, () => now);
const status = async () => (await env.DB.prepare("select payment_status from orders where id = 'ord_a'").first<{ payment_status: string }>())?.payment_status;
const checkout = vi.fn(async ({ paymentId }: { paymentId: string }) => ({ sessionId: `cs_${paymentId}`, url: `https://checkout.stripe.test/${paymentId}`, expiresAt: NOW + 3_600_000 }));

beforeAll(applyMigrations);

beforeEach(async () => {
  checkout.mockClear();
  await env.DB.batch([
    env.DB.prepare("delete from stripe_events"),
    env.DB.prepare("delete from relay_outbox"),
    env.DB.prepare("delete from wallet_entries"),
    env.DB.prepare("delete from payments"),
    env.DB.prepare("delete from order_activity"),
    env.DB.prepare("delete from orders"),
    env.DB.prepare("delete from customers"),
    env.DB.prepare("delete from users"),
    env.DB.prepare("insert into users (id, name, email, status, created_at, updated_at) values ('usr_o', 'Olive', 'o@x.io', 'active', ?, ?)").bind(NOW, NOW),
    orgStmt(),
    env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name, email) values ('cus_a', ?, ?, ?, 'Asha', 'asha@x.io')").bind(NOW, NOW, TEST_ORG),
    // AED 540.00 in fils.
    env.DB.prepare(`insert into orders (id, created_at, updated_at, organization_id, customer_id, plan_key, tier, days, start_date, price_per_day, total)
      values ('ord_a', ?, ?, ?, 'cus_a', 'balanced', 'M', 6, '2026-12-09', 9000, 54000)`).bind(NOW, NOW, TEST_ORG),
  ]);
});

test("recorded payments move the order from part paid to paid, and never past what is owed", async () => {
  expect(await svc().record({ orderId: "ord_a", method: "cash", amountAed: 200 }, owner)).toMatchObject({ ok: true });
  expect(await status()).toBe("partial");
  expect(await svc().record({ orderId: "ord_a", method: "bank_transfer", amountAed: 400 }, owner)).toEqual({ ok: false, code: "overpay" });
  await svc().record({ orderId: "ord_a", method: "bank_transfer", amountAed: 340, reference: "TRX-1" }, owner);
  expect(await status()).toBe("paid");
  expect((await svc().forOrder("ord_a"))?.outstandingAed).toBe(0);
});

test("a Stripe link is for what is owed, reused while open, and paid once even if the event repeats", async () => {
  await svc().record({ orderId: "ord_a", method: "cash", amountAed: 40 }, owner);
  const first = await svc().stripeLink("ord_a", owner, checkout);
  const again = await svc().stripeLink("ord_a", owner, checkout);
  expect(first).toMatchObject({ ok: true });
  expect(again).toEqual(first);
  expect(checkout).toHaveBeenCalledTimes(1);
  expect(checkout.mock.calls[0]![0]).toMatchObject({ amount: 50000, email: "asha@x.io" });

  const id = (first as { id: string }).id;
  const paid = { kind: "paid" as const, eventId: "evt_1", piId: "pi_1", paymentRef: id, amountCents: 50000, currency: "aed" };
  expect(await svc().applyStripe(paid)).toBe("applied");
  expect(await svc().applyStripe(paid)).toBe("duplicate");
  expect(await status()).toBe("paid");
  expect(await svc().stripeLink("ord_a", owner, checkout)).toEqual({ ok: false, code: "nothing_owed" });
});

test("a Stripe refund goes to Stripe first; its webhook sets the same running total", async () => {
  const link = (await svc().stripeLink("ord_a", owner, checkout)) as { id: string };
  await svc().applyStripe({ kind: "paid", eventId: "evt_1", piId: "pi_1", paymentRef: link.id, amountCents: 54000, currency: "aed" });
  const refunder = vi.fn(async () => {});
  expect(await svc().refund({ id: link.id, amountAed: 600 }, owner, refunder)).toEqual({ ok: false, code: "too_much_refund" });
  await svc().refund({ id: link.id, amountAed: 90 }, owner, refunder);
  expect(refunder).toHaveBeenCalledWith("pi_1", 9000, `refund:${link.id}:9000`);
  expect(await status()).toBe("partial");
  await svc().applyStripe({ kind: "refunded", eventId: "evt_2", piId: "pi_1", amountRefundedCents: 9000, fullyRefunded: false });
  expect((await svc().forOrder("ord_a"))?.paidAed).toBe(450);
});

test("an expired link reads as expired and does not count as open", async () => {
  await svc().stripeLink("ord_a", owner, checkout);
  const later = svc(NOW + 2 * 3_600_000);
  expect((await later.forOrder("ord_a"))?.payments[0]?.status).toBe("expired");
  expect(await later.hasOpenStripe()).toBe(false);
  expect(await svc().hasOpenStripe()).toBe(true);
});

const paidFor = async (id: string) => (await svc().forOrder("ord_a"))?.payments.find((p) => p.id === id);
const count = async (query: string) => (await env.DB.prepare(query).first<{ n: number }>())!.n;
const emails = () => count("select count(*) as n from relay_outbox where event = 'refund_issued'");

async function stripePaid() {
  const link = (await svc().stripeLink("ord_a", owner, checkout)) as { id: string };
  await svc().applyStripe({ kind: "paid", eventId: "evt_1", piId: "pi_1", paymentRef: link.id, amountCents: 54000, currency: "aed" });
  return link.id;
}

test("two refunds of the same cash at once: one is refused and nothing is refunded twice", async () => {
  const pay = (await svc().record({ orderId: "ord_a", method: "cash", amountAed: 540 }, owner)) as { id: string };
  const results = await Promise.all([svc().refund({ id: pay.id, amountAed: 540 }, owner), svc().refund({ id: pay.id, amountAed: 540 }, owner)]);
  expect(results.filter((r) => r.ok)).toHaveLength(1);
  expect(results.find((r) => !r.ok)).toEqual({ ok: false, code: "payment_changed" });
  expect((await paidFor(pay.id))?.refundedAed).toBe(540);
  expect(await emails()).toBe(1);
});

test("two wallet refunds at once put the money back once", async () => {
  await env.DB.prepare(`insert into payments (id, created_at, updated_at, organization_id, order_id, customer_id, method, status, amount, paid_at)
    values ('pay_w', ?, ?, ?, 'ord_a', 'cus_a', 'wallet', 'paid', 54000, ?)`).bind(NOW, NOW, TEST_ORG, NOW).run();
  await Promise.all([svc().refund({ id: "pay_w", amountAed: 540 }, owner), svc().refund({ id: "pay_w", amountAed: 540 }, owner)]);
  expect(await count("select count(*) as n from wallet_entries where type = 'refund'")).toBe(1);
});

test("a webhook that beats the staff refund is not counted a second time", async () => {
  const id = await stripePaid();
  const fastWebhook = async () => {
    await svc().applyStripe({ kind: "refunded", eventId: "evt_2", piId: "pi_1", amountRefundedCents: 9000, fullyRefunded: false });
  };
  expect(await svc().refund({ id, amountAed: 90 }, owner, fastWebhook)).toMatchObject({ ok: true });
  expect((await paidFor(id))?.refundedAed).toBe(90);
  expect(await emails()).toBe(1);
});

test("an older refund event arriving late does not lower the total", async () => {
  const id = await stripePaid();
  await svc().applyStripe({ kind: "refunded", eventId: "evt_3", piId: "pi_1", amountRefundedCents: 20000, fullyRefunded: false });
  await svc().applyStripe({ kind: "refunded", eventId: "evt_2", piId: "pi_1", amountRefundedCents: 9000, fullyRefunded: false });
  expect((await paidFor(id))?.refundedAed).toBe(200);
});

test("two cash payments at once never take more than is owed", async () => {
  const input = { orderId: "ord_a", method: "cash" as const, amountAed: 540 };
  const results = await Promise.all([svc().record(input, owner), svc().record(input, owner)]);
  expect(results.filter((r) => r.ok)).toHaveLength(1);
  expect(await count("select coalesce(sum(amount), 0) as n from payments where status = 'paid'")).toBe(54000);
});

const refundLogs = () => count("select count(*) as n from order_activity where type = 'refund'");

test("a double-clicked Stripe refund is logged once and both clicks succeed", async () => {
  const id = await stripePaid();
  const stripe = async () => 9000;
  const results = await Promise.all([svc().refund({ id, amountAed: 90 }, owner, stripe), svc().refund({ id, amountAed: 90 }, owner, stripe)]);
  expect(results.map((r) => r.ok)).toEqual([true, true]);
  expect(await refundLogs()).toBe(1);
});

test("two different Stripe refunds at once record what Stripe has refunded in total", async () => {
  const id = await stripePaid();
  let charged = 0;
  const stripe = async (_intent: string, amount: number) => (charged += amount);
  await Promise.all([svc().refund({ id, amountAed: 90 }, owner, stripe), svc().refund({ id, amountAed: 100 }, owner, stripe)]);
  expect((await paidFor(id))?.refundedAed).toBe(190);
  await svc().applyStripe({ kind: "refunded", eventId: "evt_2", piId: "pi_1", amountRefundedCents: 19000, fullyRefunded: false });
  expect(await refundLogs()).toBe(2);
  expect(await emails()).toBe(2);
});

test("the method filter narrows rows and pages, and a page past the end shows the last", async () => {
  const seed = (org: string, customer: string, order: string, count: number) =>
    env.DB.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${count})
      INSERT INTO payments (id, created_at, updated_at, organization_id, order_id, customer_id, method, status, amount)
      SELECT '${org}_' || i, i, i, '${org}', '${order}', '${customer}', 'cash', 'paid', 100 FROM n`);
  await env.DB.batch([
    env.DB.prepare("insert or ignore into organizations (id, name, slug, created_at) values ('org_c2', 'C2', 'c2', ?)").bind(NOW),
    env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name) values ('cus_c2', 1, 1, 'org_c2', 'Other')"),
    env.DB.prepare(`insert into orders (id, created_at, updated_at, organization_id, customer_id, plan_key, tier, days, start_date, price_per_day, total)
      values ('ord_c2', 1, 1, 'org_c2', 'cus_c2', 'balanced', 'M', 6, '2026-12-09', 9000, 54000)`),
    seed(TEST_ORG, "cus_a", "ord_a", 26),
    seed("org_c2", "cus_c2", "ord_c2", 30),
    env.DB.prepare("update payments set method = 'bank_transfer' where id = ?").bind(`${TEST_ORG}_3`),
  ]);
  expect(await svc().list({ tab: "all", page: 9 })).toMatchObject({ page: 2, pages: 2, rows: [{ id: `${TEST_ORG}_1` }] });
  expect(await svc().list({ tab: "all", method: "bank_transfer", page: 9 })).toMatchObject({ page: 1, pages: 1, rows: [{ id: `${TEST_ORG}_3` }] });
});

test("one payment opens with its order's plan, and only for its own organisation", async () => {
  const { id } = (await svc().stripeLink("ord_a", owner, checkout)) as { id: string };
  expect(await svc().get(id)).toMatchObject({ id, orderId: "ord_a", customerId: "cus_a", customerName: "Asha", planName: "balanced", amountAed: 540, status: "pending" });
  expect(await createPaymentService(getDb(env), "org_other", () => NOW).get(id)).toBeNull();
});

test("a page past the end of the list shows the last page", async () => {
  await svc().record({ orderId: "ord_a", method: "cash", amountAed: 40 }, owner);
  expect(await svc().list({ tab: "all", page: 9 })).toMatchObject({ page: 1, pages: 1, rows: [{ amountAed: 40 }] });
});

test("staff correct a payment reference, but not a Stripe one", async () => {
  const cash = (await svc().record({ orderId: "ord_a", method: "bank_transfer", amountAed: 40, reference: "TRX-1" }, owner)) as { id: string };
  expect(await svc().setReference(cash.id, "TRX-2", owner)).toEqual({ ok: true });
  expect((await svc().forOrder("ord_a"))?.payments[0]?.reference).toBe("TRX-2");
  const log = await env.DB.prepare("select data from order_activity where type = 'reference_changed'").first<{ data: string }>();
  expect(JSON.parse(log!.data)).toEqual({ reference: "TRX-2" });

  const link = (await svc().stripeLink("ord_a", owner, checkout)) as { id: string };
  expect(await svc().setReference(link.id, "x", owner)).toEqual({ ok: false, code: "invalid" });
  expect(await createPaymentService(getDb(env), "org_other", () => NOW).setReference(cash.id, "x", owner)).toEqual({ ok: false, code: "not_found" });
});
