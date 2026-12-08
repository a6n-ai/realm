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
