import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import Stripe from "stripe";

const secret = "whsec_test";
const stripe = new Stripe("sk_test_dummy", { apiVersion: "2026-09-30.endive" });
const intent = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock("@/lib/payments/stripe.d1", () => ({ stripeRuntime: async () => ({ stripe, cfg: { surcharge: {}, tax: {} } }), stripeDeps: {}, customerStore: {}, clearStripeCustomer: async () => {} }));
vi.mock("@foundry/payments/stripe", async (orig) => ({ ...(await orig<object>()), getWebhookSecret: async () => secret, fetchIntentStatus: async () => intent.current }));
vi.mock("@/lib/tax/checkout-taxes", () => ({ stripeTaxFor: vi.fn() }));
vi.mock("@/lib/orders/wordpress-import", () => ({ isWordpressImport: () => false }));

import * as schema from "@/db/d1/schema";
import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import { provideSettleDeps, provideSideEffects, type RefundSideEffects, type SettleDeps } from "../d1-seams";
import { handleStripeWebhook, reprocessStripeEvent } from "../stripe-webhook.d1";

let h: Awaited<ReturnType<typeof openD1>>;
const notifyApproved = vi.fn(async () => {});
const settle = {
  verify: {
    start: { foodCategory: async () => "indian", startDateFor: async (_db: unknown, o: { startDate: string }) => o.startDate, assertStartable: async () => {}, scheduleDeliveries: vi.fn(async () => {}), flag: vi.fn(async () => {}) },
    loadCoupon: async () => null,
    awardConfigs: async () => ({
      coins: { pct: 2.5, cap: null, rate: 0.01, currency: "CAD" },
      referral: { mode: "flat" as const, referrerValue: 0, friendValue: 0, maxPerReferrer: null, rate: null, walletCap: null },
    }),
    shiftMissedDeliveries: async () => {},
    notifyApproved,
  },
  addon: { decide: async () => ({ kind: "not_applied", why: "test" }), refund: async () => {}, flag: async () => {} },
};

beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
  await h.db.insert(schema.app).values({ timezone: "UTC", cutoffHour: 17, currency: "CAD", integrationsConfig: { stripe: {} } } as never);
  provideSideEffects({ staffNotice: async () => {}, orderNotice: async () => {}, reverseRewards: async () => [] } as RefundSideEffects);
  provideSettleDeps(settle as unknown as SettleDeps);
});
afterAll(async () => { provideSideEffects(null); provideSettleDeps(null); bindDbForTests(null); await h?.close(); });
beforeEach(() => vi.clearAllMocks());

const one = async <T>(q: string) => (await h.d1.prepare(q).first<T>())!;
const count = async (q: string) => (await one<{ n: number }>(q)).n;

async function seedPayment() {
  const { order, org } = await seedOrder(h.db, "pending");
  const [pay] = await h.db.insert(schema.payments).values({ orderId: order.id, organizationId: org.id, method: "stripe", status: "awaiting_payment", amount: "50.00", providerRef: `pi_${order.id}` } as never).returning();
  intent.current = { status: "succeeded", paymentRef: pay!.id, amountReceivedCents: 5000, currency: "cad" };
  return { order, org, pay: pay! };
}

async function signed(id: string, type: string, object: Record<string, unknown>) {
  const body = JSON.stringify({ id, object: "event", type, api_version: "2026-09-30.endive", data: { object } });
  return [body, await stripe.webhooks.generateTestHeaderStringAsync({ payload: body, secret })] as const;
}
const succeeded = (id: string, pay: { id: string; providerRef: string | null }) =>
  signed(id, "payment_intent.succeeded", { id: pay.providerRef, object: "payment_intent", status: "succeeded", amount_received: 5000, currency: "cad", metadata: { paymentRef: pay.id }, created: 1 });

describe("handleStripeWebhook on D1", () => {
  it("rejects a bad or missing signature and stores nothing", async () => {
    expect((await handleStripeWebhook("{}", "t=1,v1=nope")).status).toBe(400);
    expect((await handleStripeWebhook("{}", null)).status).toBe(400);
    expect(await count("select count(*) n from stripe_events")).toBe(0);
  });

  it("books a paid event once across a concurrent double delivery and a later replay", async () => {
    const { order, pay } = await seedPayment();
    const [b, sig] = await succeeded("evt_paid", pay);
    const both = await Promise.all([handleStripeWebhook(b, sig), handleStripeWebhook(b, sig)]);
    // The delivery that finds the other one still running the steps answers 500, so Stripe retries it.
    expect(both.map((r) => r.status)).toContain(200);
    const first = await one<{ processed_at: number; payment_id: string; error: string | null }>("select processed_at, payment_id, error from stripe_events where event_id = 'evt_paid'");
    expect((await handleStripeWebhook(b, sig)).status).toBe(200);
    expect(await count(`select count(*) n from ledger_entries where payment_id = '${pay.id}' and type = 'payment'`)).toBe(1);
    expect((await one<{ amount: number }>(`select amount from ledger_entries where payment_id = '${pay.id}'`)).amount).toBe(5000);
    expect(await count("select count(*) n from stripe_events where event_id = 'evt_paid'")).toBe(1);
    expect(await one("select processed_at, payment_id, error from stripe_events where event_id = 'evt_paid'")).toEqual(first);
    expect(first).toMatchObject({ payment_id: pay.id, error: null });
    expect(await count(`select count(*) n from orders where id = '${order.id}' and status = 'active'`)).toBe(1);
    expect(await count("select json_extract(integrations_config, '$.stripe.lastEventAt') > 0 n from app")).toBe(1);
  });

  it("leaves a captured payment's event open until its steps finish, and the retry finishes them", async () => {
    const { pay } = await seedPayment();
    notifyApproved.mockRejectedValueOnce(new Error("down"));
    const [b, sig] = await succeeded("evt_retry", pay);
    expect((await handleStripeWebhook(b, sig)).status).not.toBe(200);
    expect((await one<{ p: number | null }>("select processed_at p from stripe_events where event_id = 'evt_retry'")).p).toBeNull();
    expect((await handleStripeWebhook(b, sig)).status).toBe(200);
    expect(notifyApproved).toHaveBeenCalledTimes(2);
    expect(await count(`select count(*) n from payment_effects where payment_id = '${pay.id}'`)).toBe(8);
    expect(await count(`select count(*) n from ledger_entries where payment_id = '${pay.id}' and type = 'payment'`)).toBe(1);
  });

  it("books a refund once however often it is delivered", async () => {
    const { pay } = await seedPayment();
    await handleStripeWebhook(...(await succeeded("evt_paid_r", pay)));
    const [b, sig] = await signed("evt_refund", "charge.refunded", { id: "ch_1", object: "charge", payment_intent: pay.providerRef, amount: 5000, amount_refunded: 5000, refunded: true, metadata: {} });
    await Promise.all([handleStripeWebhook(b, sig), handleStripeWebhook(b, sig)]);
    expect((await handleStripeWebhook(b, sig)).status).toBe(200);
    expect(await count(`select count(*) n from ledger_entries where payment_id = '${pay.id}' and type = 'refund'`)).toBe(1);
    expect(await count(`select count(*) n from payments where id = '${pay.id}' and status = 'refunded'`)).toBe(1);
  });

  it("records the failure, leaves the event open, and staff reprocess is scoped to the payment's client", async () => {
    const { org, pay } = await seedPayment();
    notifyApproved.mockRejectedValueOnce(new Error("down"));
    expect((await handleStripeWebhook(...(await succeeded("evt_fail", pay)))).status).toBe(500);
    expect(await one("select processed_at, error from stripe_events where event_id = 'evt_fail'")).toEqual({ processed_at: null, error: "down" });
    await expect(reprocessStripeEvent("evt_fail", [])).rejects.toThrow("Event not found");
    await expect(reprocessStripeEvent("evt_fail", ["org_other"])).rejects.toThrow("Event not found");
    await reprocessStripeEvent("evt_fail", [org.id]);
    expect(await count("select count(*) n from stripe_events where event_id = 'evt_fail' and processed_at is not null and error is null")).toBe(1);
    expect(await count(`select count(*) n from ledger_entries where payment_id = '${pay.id}'`)).toBe(1);
    await expect(reprocessStripeEvent("evt_fail", "all")).rejects.toThrow("already processed");
  });
});
