import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";

const stripe = vi.hoisted(() => ({
  intent: { status: "succeeded", paymentRef: "", amountReceivedCents: 5000, currency: "cad" } as Record<string, unknown>,
}));
vi.mock("@/lib/payments/stripe.d1", () => ({ stripeRuntime: async () => ({ stripe: {}, cfg: { surcharge: {}, tax: {} } }), customerStore: {}, clearStripeCustomer: async () => {} }));
vi.mock("@foundry/payments/stripe", () => ({
  fetchIntentStatus: async () => stripe.intent,
  chargeSavedCard: vi.fn(), createAndConfirmIntent: vi.fn(), defaultCard: vi.fn(), ensureCustomer: vi.fn(), listCards: vi.fn(),
  listIntents: vi.fn(), previewConfirmationToken: vi.fn(), surchargeCents: () => 0, refundIntent: vi.fn(),
}));
vi.mock("@/lib/tax/checkout-taxes", () => ({ stripeTaxFor: vi.fn() }));
vi.mock("@/lib/orders/wordpress-import", () => ({ isWordpressImport: () => false }));

import * as schema from "@/db/d1/schema";
import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import { reverseRewards } from "../reward-reversal.d1";
import { creditCoins } from "@/lib/wallet/wallet.d1";
import { provideSettleDeps, provideSideEffects, type RefundSideEffects, type SettleDeps } from "../d1-seams";
import { recordStripeRefund, settleStripePayment } from "../payment-stripe.d1";

let h: Awaited<ReturnType<typeof openD1>>;
const fx = { staffNotice: vi.fn(), orderNotice: vi.fn(), reverseRewards: vi.fn(async () => [] as { sql: string; params: unknown[] }[]) } satisfies Record<keyof RefundSideEffects, ReturnType<typeof vi.fn>>;

const settle = {
  verify: {
    start: { foodCategory: async () => "indian", startDateFor: async (_db: unknown, o: { startDate: string }) => o.startDate, assertStartable: async () => {}, scheduleDeliveries: vi.fn(async () => {}), flag: vi.fn(async () => {}) },
    loadCoupon: vi.fn(async () => null),
    awardConfigs: async () => ({
      coins: { pct: 2.5, cap: null, rate: 0.01, currency: "CAD" },
      referral: { mode: "flat" as const, referrerValue: 0, friendValue: 0, maxPerReferrer: null, rate: null, walletCap: null },
    }),
    shiftMissedDeliveries: vi.fn(async () => {}),
    notifyApproved: vi.fn(async () => {}),
  },
  addon: {
    decide: vi.fn(async () => ({ kind: "not_applied", why: "test" })),
    refund: vi.fn(async () => {}),
    flag: vi.fn(async () => {}),
  },
};

beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
  await h.db.insert(schema.app).values({ timezone: "UTC", cutoffHour: 17, currency: "CAD" } as never);
  provideSideEffects(fx as unknown as RefundSideEffects);
  provideSettleDeps(settle as unknown as SettleDeps);
});
afterAll(async () => { provideSideEffects(null); provideSettleDeps(null); bindDbForTests(null); await h?.close(); });
beforeEach(() => { vi.clearAllMocks(); stripe.intent = { status: "succeeded", paymentRef: "", amountReceivedCents: 5000, currency: "cad" }; });

const count = async (sqlText: string) => (await h.d1.prepare(sqlText).first<{ n: number }>())!.n;

async function seedPayment(orderStatus: "pending" | "active" | "cancelled", over: Partial<typeof schema.payments.$inferInsert> = {}) {
  const { order, org } = await seedOrder(h.db, orderStatus);
  const [pay] = await h.db.insert(schema.payments).values({
    orderId: order.id, organizationId: org.id, method: "stripe", status: "awaiting_payment", amount: "50.00", providerRef: `pi_${order.id}`, ...over,
  }).returning();
  stripe.intent = { ...stripe.intent, paymentRef: pay!.id };
  return { order, pay: pay! };
}

describe("settleStripePayment", () => {
  it("amount mismatch: not settled, one activity however many times Stripe retries", async () => {
    const { order, pay } = await seedPayment("pending");
    stripe.intent = { ...stripe.intent, amountReceivedCents: 4000 };
    const results = await Promise.all(Array.from({ length: 5 }, () => settleStripePayment({ paymentRef: pay.id }, "webhook")));
    expect(new Set(results)).toEqual(new Set(["amount_mismatch"]));
    expect(await count(`select count(*) n from order_activities where order_id = '${order.id}' and type = 'payment_failed'`)).toBe(1);
    expect(settle.verify.start.scheduleDeliveries).not.toHaveBeenCalled();
    expect(fx.staffNotice).toHaveBeenCalledTimes(5);
  });

  it("a payment on a cancelled order is flagged, not settled", async () => {
    const { order, pay } = await seedPayment("cancelled");
    expect(await settleStripePayment({ paymentRef: pay.id }, "return")).toBe("order_cancelled");
    expect(await count(`select count(*) n from order_activities where order_id = '${order.id}' and type = 'payment_failed'`)).toBe(1);
    expect(fx.staffNotice).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ dedupeKey: `paid_not_started:${order.id}` }));
    expect(settle.verify.start.scheduleDeliveries).not.toHaveBeenCalled();
  });

  it("a PI that belongs to another payment is not settled", async () => {
    const { pay } = await seedPayment("pending");
    stripe.intent = { ...stripe.intent, paymentRef: "pay_other" };
    expect(await settleStripePayment({ paymentRef: pay.id }, "webhook")).toBe("amount_mismatch");
    expect(settle.verify.start.scheduleDeliveries).not.toHaveBeenCalled();
  });

  it("two settles at once stamp one event id and both reach verifyPayment, whose own guard is the single winner", async () => {
    const { pay } = await seedPayment("pending");
    const out = await Promise.all([
      settleStripePayment({ paymentRef: pay.id }, "webhook", "evt_a"),
      settleStripePayment({ paymentRef: pay.id }, "return", "evt_b"),
    ]);
    expect(out).toEqual(["paid", "paid"]);
    const [row] = await h.db.select().from(schema.payments).where(eq(schema.payments.id, pay.id));
    expect(["evt_a", "evt_b"]).toContain(row!.providerEventId);
    expect(row!.providerCheckedAt).not.toBeNull();
  });

  it("a card capture settles through D1 verifyPayment: paid, every step marked, the order started once", async () => {
    const { order, pay } = await seedPayment("pending");
    expect(await settleStripePayment({ paymentRef: pay.id }, "return")).toBe("paid");
    expect((await h.db.select().from(schema.payments).where(eq(schema.payments.id, pay.id)))[0]!.status).toBe("paid");
    expect(await count(`select count(*) n from payment_effects where payment_id = '${pay.id}'`)).toBe(8);
    expect(await count(`select count(*) n from payment_effects where payment_id = '${pay.id}' and step = 'captured:d1'`)).toBe(1);
    expect(await count(`select count(*) n from orders where id = '${order.id}' and status = 'active'`)).toBe(1);
    expect(settle.verify.start.scheduleDeliveries).toHaveBeenCalledTimes(1);
    expect(settle.verify.notifyApproved).toHaveBeenCalledTimes(1);
  });

  it("a paid add-on payment whose effects are missing is resumed through the D1 add-on settle", async () => {
    const { order, pay } = await seedPayment("active", { status: "paid", capturedAt: Date.now() - 600_000, addonRequest: { selections: [], openTiffins: 10, amountDue: 50, taxes: [] } as never });
    // A paid add-on with no capture marker was not captured by D1 (imported, or recorded by staff): a webhook for it applies and refunds nothing.
    expect(await settleStripePayment({ paymentRef: pay.id }, "webhook")).toBe("already_paid");
    expect(settle.addon.decide).not.toHaveBeenCalled();
    await h.d1.exec(`insert into payment_effects (id, payment_id, step, done_at) values ('pfx_cap_${pay.id}', '${pay.id}', 'captured:d1', 1)`);
    expect(await settleStripePayment({ paymentRef: pay.id }, "webhook")).toBe("already_paid");
    expect(settle.addon.decide).toHaveBeenCalledTimes(1);
    expect(settle.addon.flag).toHaveBeenCalledWith(expect.anything(), order.id, expect.any(String), `addon_not_applied:${pay.id}`);
    expect(await count(`select count(*) n from payment_effects where payment_id = '${pay.id}' and step = 'addon_decide'`)).toBe(1);
    expect(await settleStripePayment({ paymentRef: pay.id }, "webhook")).toBe("already_paid");
    expect(settle.addon.decide).toHaveBeenCalledTimes(1);
  });

  it("an already paid payment returns already_paid and flags a second PI as a duplicate charge", async () => {
    const { pay } = await seedPayment("active", { status: "paid", providerRef: "pi_first" });
    expect(await settleStripePayment({ paymentRef: pay.id, piId: "pi_second" }, "webhook")).toBe("already_paid");
    expect(await count(`select count(*) n from order_activities where order_id = '${pay.orderId}' and note like 'Duplicate card charge%'`)).toBe(1);
  });
});

describe("recordStripeRefund", () => {
  const refund = (pay: { providerRef: string | null }, eventId: string, cents: number, full: boolean) =>
    recordStripeRefund({ piId: pay.providerRef!, eventId: `${eventId}_${pay.providerRef}`, amountRefundedCents: cents, fullyRefunded: full });
  const ledger = (paymentId: string) => h.d1.prepare(`select amount from ledger_entries where payment_id = '${paymentId}' and type = 'refund' order by created_at`).all<{ amount: number }>().then((r: { results: { amount: number }[] }) => r.results.map((x) => x.amount));

  it("the same full-refund webhook delivered twice at once books it once and completes once", async () => {
    const { pay } = await seedPayment("active", { status: "paid" });
    // One runs; the other meets the lease and is told to retry, which Stripe does.
    const first = await Promise.allSettled([refund(pay, "evt_full", 5000, true), refund(pay, "evt_full", 5000, true)]);
    expect(first.filter((r) => r.status === "fulfilled").length).toBeGreaterThanOrEqual(1);
    await refund(pay, "evt_full", 5000, true);
    expect(await ledger(pay.id)).toEqual([5000]);
    const [row] = await h.db.select().from(schema.payments).where(eq(schema.payments.id, pay.id));
    expect(row!.status).toBe("refunded");
    expect(await count(`select count(*) n from order_activities where order_id = '${pay.orderId}' and type = 'payment_refunded'`)).toBe(1);
  });

  it("a partial refund then the full one books each delta once, and an older lower total books nothing", async () => {
    const { pay } = await seedPayment("active", { status: "paid" });
    await refund(pay, "evt_p1", 2000, false);
    await refund(pay, "evt_p1_replay", 2000, false);
    await refund(pay, "evt_full", 5000, true);
    await refund(pay, "evt_stale", 3000, false);
    expect(await ledger(pay.id)).toEqual([2000, 3000]);
    const [row] = await h.db.select().from(schema.payments).where(eq(schema.payments.id, pay.id));
    expect(row!.status).toBe("refunded");
  });

  it("the clawback and the refunded flip are one batch: a reward granted before it is reversed, one after it is refused", async () => {
    const { order, pay } = await seedPayment("active", { status: "paid" });
    const userId = (await h.db.select().from(schema.orders).where(eq(schema.orders.id, order.id)))[0]!.userId!;
    fx.reverseRewards.mockImplementationOnce(reverseRewards as never);
    await creditCoins(h.db, { userId, coins: 50, eventType: "order_activated", sourceType: "order", sourceId: order.id, memo: "x", cap: null, requirePaid: pay.id });
    await refund(pay, "evt_batch", 5000, true);
    const net = await h.d1.prepare(`select cast(coalesce(sum(case when direction='credit' then coins else -coins end),0) as integer) n from wallet_ledger where user_id = '${userId}'`).first<{ n: number }>();
    expect(net!.n).toBe(0);
    expect((await h.db.select().from(schema.payments).where(eq(schema.payments.id, pay.id)))[0]!.status).toBe("refunded");
    expect(await creditCoins(h.db, { userId, coins: 10, eventType: "referral_friend", sourceType: "referral", sourceId: "late", memo: "x", cap: null, requirePaid: pay.id })).toBe("not_paid");
  });

  it("a crash after the ledger insert is finished by the replay: rewards reversed, payment refunded, one activity", async () => {
    const { pay } = await seedPayment("active", { status: "paid" });
    fx.orderNotice.mockRejectedValueOnce(new Error("relay down"));
    await expect(refund(pay, "evt_crash", 5000, true)).rejects.toThrow("relay down");
    expect((await h.db.select().from(schema.payments).where(eq(schema.payments.id, pay.id)))[0]!.status).toBe("paid");
    expect(await ledger(pay.id)).toEqual([5000]);
    await refund(pay, "evt_crash", 5000, true);
    expect((await h.db.select().from(schema.payments).where(eq(schema.payments.id, pay.id)))[0]!.status).toBe("refunded");
    expect(await ledger(pay.id)).toEqual([5000]);
    expect(await count(`select count(*) n from order_activities where order_id = '${pay.orderId}' and type = 'payment_refunded'`)).toBe(1);
    expect(fx.reverseRewards).toHaveBeenCalledTimes(1);
  });

  it("a refund that lands while settle steps run is told to retry, and finishes once the lease frees", async () => {
    const { pay } = await seedPayment("active", { status: "paid" });
    const { acquireLease, releaseLease } = await import("@/lib/runtime/lease.d1");
    expect(await acquireLease(`settle:${pay.id}`, "settler", 60_000)).toBe(true);
    await expect(refund(pay, "evt_busy", 5000, true)).rejects.toThrow("settle in progress");
    await releaseLease(`settle:${pay.id}`, "settler");
    await refund(pay, "evt_busy", 5000, true);
    expect((await h.db.select().from(schema.payments).where(eq(schema.payments.id, pay.id)))[0]!.status).toBe("refunded");
  });

  it("a refund for a cancelled order that never settled is noted once", async () => {
    const { order, pay } = await seedPayment("cancelled");
    await refund(pay, "evt_c", 5000, true);
    await refund(pay, "evt_c", 5000, true);
    expect(await count(`select count(*) n from order_activities where order_id = '${order.id}' and type = 'payment_refunded'`)).toBe(1);
  });

  it("a refund that arrives before the payment settled throws so Stripe retries it", async () => {
    const { pay } = await seedPayment("pending");
    await expect(refund(pay, "evt_early", 5000, true)).rejects.toThrow("not settled yet");
  });
});
