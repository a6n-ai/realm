import type { IntentResult, IntentStatus } from "@foundry/payments/stripe";
import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test, vi } from "vitest";
import { actorOf, orgStmt, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { setCardNeedsApproval } from "../card-approval";
import { type CardGateway, createCardPay } from "../card-pay";
import { createPaymentService } from "../service";
import { settleStripe } from "../settle";

const NOW = Date.parse("2026-12-08T06:00:00Z");
const staff = actorOf("usr_a", "Asha", "owner");
const db = () => getDb(env);
const svc = () => createPaymentService(db(), TEST_ORG, () => NOW);
const all = async (q: string) => (await env.DB.prepare(q).all()).results;
const order = () => env.DB.prepare("select status, payment_status from orders").first();

/** Stripe in memory: each charge makes one intent in the state asked for. */
function fakeStripe(next: IntentStatus["status"] = "succeeded") {
  const intents = new Map<string, IntentStatus>();
  const state = { next, linkPaid: false };
  const gateway = {
    charge: vi.fn(async (p: Parameters<CardGateway["charge"]>[0]): Promise<IntentResult> => {
      const piId = `pi_${intents.size + 1}`;
      intents.set(piId, { piId, status: state.next, amountReceivedCents: state.next === "succeeded" ? p.amount : 0, currency: "aed", paymentRef: p.paymentId, created: 0 });
      if (state.next === "requires_payment_method") return { status: "failed", piId, clientSecret: null, reason: "Your card was declined." };
      return { status: state.next as IntentResult["status"], piId, clientSecret: "secret" };
    }),
    status: vi.fn(async (id: string) => intents.get(id)!),
    cancelIntent: vi.fn(async (id: string) => void intents.set(id, { ...intents.get(id)!, status: "canceled" })),
    closeLink: vi.fn(async (_id: string) => state.linkPaid),
  } satisfies CardGateway;
  const cards = (at = NOW) => createCardPay(db(), TEST_ORG, gateway, () => at);
  return {
    gateway,
    state,
    finish: (id: string) => intents.set(id, { ...intents.get(id)!, status: "succeeded", amountReceivedCents: 54000 }),
    pay: (at?: number) => cards(at).pay("ord_a", "usr_a", "ctoken_1"),
    check: () => cards().check("ord_a"),
  };
}

beforeAll(applyMigrations);

beforeEach(async () => {
  await env.DB.batch([
    ...["stripe_events", "relay_outbox", "wallet_entries", "payments", "order_activity", "deliveries", "orders", "customers", "users"].map((t) => env.DB.prepare(`delete from ${t}`)),
    env.DB.prepare("insert into users (id, name, email, status, created_at, updated_at) values ('usr_a', 'Asha', 'asha@x.io', 'active', ?, ?)").bind(NOW, NOW),
    orgStmt(),
    env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name, email) values ('cus_a', ?, ?, ?, 'Asha', 'asha@x.io')").bind(NOW, NOW, TEST_ORG),
    env.DB.prepare(`insert into orders (id, created_at, updated_at, organization_id, customer_id, plan_key, tier, days, start_date, price_per_day, total, status)
      values ('ord_a', ?, ?, ?, 'cus_a', 'balanced', 'M', 6, '2026-12-14', 9000, 54000, 'pending')`).bind(NOW, NOW, TEST_ORG),
  ]);
  await setCardNeedsApproval(db(), TEST_ORG, false);
});

test("a charge for what is owed pays and starts the order, and its webhook changes nothing", async () => {
  await svc().record({ orderId: "ord_a", method: "cash", amountAed: 40 }, staff);
  const s = fakeStripe();
  expect(await s.pay()).toEqual({ kind: "paid" });
  expect(s.gateway.charge).toHaveBeenCalledWith(expect.objectContaining({ amount: 50000, tokenId: "ctoken_1" }));
  expect(await order()).toEqual({ status: "active", payment_status: "paid" });

  const [pay] = await all("select id from payments where method = 'stripe'");
  const hook = { kind: "paid" as const, eventId: "evt_1", piId: "pi_1", paymentRef: pay!.id as string, amountCents: 50000, currency: "aed" };
  expect(await settleStripe(db(), TEST_ORG, hook, () => NOW)).toBe("duplicate");
  expect(await all("select id from order_activity where id like 'oac_paid_%'")).toHaveLength(1);
  expect(await s.pay()).toEqual({ kind: "failed", message: "This order is already paid." });
  expect(s.gateway.charge).toHaveBeenCalledTimes(1);
});

test("two clicks at once charge once", async () => {
  const s = fakeStripe();
  const kinds = (await Promise.all([s.pay(), s.pay()])).map((r) => r.kind).sort();
  expect(kinds).toEqual(["failed", "paid"]);
  expect(s.gateway.charge).toHaveBeenCalledTimes(1);
});

test("a declined card can be tried again on the same payment", async () => {
  const s = fakeStripe("requires_payment_method");
  expect(await s.pay()).toEqual({ kind: "failed", message: "Your card was declined." });
  expect(await order()).toEqual({ status: "pending", payment_status: "unpaid" });
  s.state.next = "succeeded";
  expect(await s.pay()).toEqual({ kind: "paid" });
  expect(s.gateway.cancelIntent).toHaveBeenCalledWith("pi_1");
  expect(await all("select id from payments")).toHaveLength(1);
});

test("a new try after the bank step finds that payment instead of charging again", async () => {
  const s = fakeStripe("requires_action");
  expect(await s.pay()).toEqual({ kind: "requires_action", clientSecret: "secret" });
  expect(await s.check()).toBe("processing");
  s.finish("pi_1");
  expect(await s.pay()).toEqual({ kind: "paid" });
  expect(s.gateway.charge).toHaveBeenCalledTimes(1);
  expect(await s.check()).toBe("paid");
  expect(await order()).toEqual({ status: "active", payment_status: "paid" });
});

test("the check after the bank step pays the order", async () => {
  const s = fakeStripe("requires_action");
  await s.pay();
  s.finish("pi_1");
  expect(await s.check()).toBe("paid");
  expect(await order()).toEqual({ status: "active", payment_status: "paid" });
});

test("a charge with no answer blocks another until the webhook has had time to report it", async () => {
  const s = fakeStripe();
  s.gateway.charge.mockRejectedValueOnce(Object.assign(new Error("timeout"), { type: "StripeConnectionError" }));
  expect((await s.pay()).kind).toBe("failed");
  expect((await s.pay()).kind).toBe("failed");
  expect(s.gateway.charge).toHaveBeenCalledTimes(1);
  expect(await s.pay(NOW + 6 * 60_000)).toEqual({ kind: "paid" });
});

test("a request Stripe refused can be tried again at once", async () => {
  const s = fakeStripe();
  s.gateway.charge.mockRejectedValueOnce(Object.assign(new Error("bad"), { type: "StripeInvalidRequestError" }));
  expect((await s.pay()).kind).toBe("failed");
  expect(await s.pay()).toEqual({ kind: "paid" });
});

test("an open Stripe page is closed first, and one already paid stops the charge", async () => {
  await svc().stripeLink("ord_a", staff, async () => ({ sessionId: "cs_1", url: "https://pay.test", expiresAt: NOW + 3_600_000 }));
  const s = fakeStripe();
  s.state.linkPaid = true;
  expect(await s.pay()).toEqual({ kind: "processing" });
  expect(s.gateway.charge).not.toHaveBeenCalled();
  s.state.linkPaid = false;
  expect(await s.pay()).toEqual({ kind: "paid" });
  expect(await all("select status from payments where session_id = 'cs_1'")).toEqual([{ status: "cancelled" }]);
});

test("an attempt made under replaced Stripe keys does not block a new one", async () => {
  const s = fakeStripe("requires_action");
  await s.pay();
  s.gateway.status.mockRejectedValueOnce(Object.assign(new Error("No such payment_intent"), { code: "resource_missing" }));
  s.state.next = "succeeded";
  expect(await s.pay()).toEqual({ kind: "paid" });
});

test("a staff link is never the popup's own row, and a cancelled order is not charged", async () => {
  const s = fakeStripe("requires_action");
  await s.pay();
  const made = await svc().stripeLink("ord_a", staff, async () => ({ sessionId: "cs_2", url: "https://pay.test/2", expiresAt: NOW + 3_600_000 }));
  expect(made).toMatchObject({ ok: true, url: "https://pay.test/2" });
  await env.DB.prepare("update orders set status = 'cancelled'").run();
  expect((await s.pay()).kind).toBe("failed");
  expect(s.gateway.charge).toHaveBeenCalledTimes(1);
});
