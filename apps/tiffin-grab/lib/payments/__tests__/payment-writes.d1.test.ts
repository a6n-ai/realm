import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { PaymentConfig } from "@foundry/payments";

vi.mock("@/lib/payments/stripe.d1", () => ({ stripeRuntime: async () => ({ stripe: {}, cfg: { publishableKey: "pk", methodLabel: "Card", surcharge: { enabled: true, ratePct: 2.4, excludeProvinces: ["QC"] } } }), customerStore: { get: async () => null }, clearStripeCustomer: async () => {} }));
vi.mock("@/lib/tax/checkout-taxes", () => ({ stripeTaxFor: vi.fn() }));
vi.mock("@/lib/orders/wordpress-import", () => ({ isWordpressImport: () => false }));

import * as schema from "@/db/d1/schema";
import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import { cardCheckoutContext } from "../card-checkout-context.d1";
import { getClaimPaymentContext, getClaimPaymentContextForOrder } from "../claim.d1";
import { orderPaymentStatuses, paidStatusOf } from "../order-payments.d1";
import { sendPaymentReminder } from "../payment-reminder.d1";
import { findUnpaidPayment, settleWithStaffProof } from "../payment-settle.d1";
import type { VerifyDeps } from "../verify.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
  await h.db.insert(schema.app).values({ timezone: "America/Edmonton", cutoffHour: 17, currency: "CAD" } as never);
});
afterAll(async () => { bindDbForTests(null); await h?.close(); });

const count = async (q: string) => (await h.d1.prepare(q).first<{ n: number }>())!.n;
const cfg = { methods: [{ id: "etransfer", label: "e-Transfer", enabled: true, payeeHandle: "pay@x.ca", requireProof: true, taxes: [] }] } as unknown as PaymentConfig;
const proof = { url: "https://x/p.png", key: "p.png", contentType: "image/png" } as never;
const deps = {
  start: { foodCategory: async () => "indian", startDateFor: async () => "2026-12-21", assertStartable: async () => {}, scheduleDeliveries: async () => {}, flag: async () => {} },
  loadCoupon: async () => null,
  awardConfigs: async () => ({ coins: { pct: 0, cap: null, rate: 0.01, currency: "CAD" }, referral: { mode: "flat" as const, referrerValue: 0, friendValue: 0, maxPerReferrer: null, rate: null, walletCap: null } }),
  shiftMissedDeliveries: async () => {},
  notifyApproved: async () => {},
} as unknown as VerifyDeps;

async function seed(over: Record<string, unknown> = {}) {
  const { order, org, user } = await seedOrder(h.db, "pending");
  const [pay] = await h.db.insert(schema.payments).values({ orderId: order.id, organizationId: org.id, method: "etransfer", status: "awaiting_payment", amount: "123.45", ...over } as never).returning();
  return { order, org, user, pay: pay!, staff: { kind: "staff" as const, userId: user.id, visible: [org.id] } };
}

describe("findUnpaidPayment", () => {
  it("finds the plan payment and fails closed outside the viewer's clients", async () => {
    const { order, org, pay } = await seed();
    expect(await findUnpaidPayment(h.db, [org.id], order.id)).toBe(pay.id);
    for (const visible of [[], ["org_other"]]) await expect(findUnpaidPayment(h.db, visible, order.id)).rejects.toThrow("No unpaid payment");
    const addon = await seed({ addonRequest: { selections: [], openTiffins: 1, amountDue: 1, taxes: [] } });
    await expect(findUnpaidPayment(h.db, "all", addon.order.id)).rejects.toThrow("No unpaid payment");
  });
});

describe("settleWithStaffProof", () => {
  it("books one payment on a double press and refuses a viewer without the client", async () => {
    const { pay, staff } = await seed();
    await expect(settleWithStaffProof(h.db, { ...staff, visible: [] }, pay.id, { proof }, cfg, deps)).rejects.toThrow("Payment not found");
    expect(await count(`select count(*) n from ledger_entries where payment_id = '${pay.id}'`)).toBe(0);
    const run = () => settleWithStaffProof(h.db, staff, pay.id, { proof, reference: "R1" }, cfg, deps);
    const out = await Promise.allSettled([run(), run()]);
    expect(out.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    await expect(run()).rejects.toThrow();
    expect(await count(`select count(*) n from ledger_entries where payment_id = '${pay.id}' and amount = 12345`)).toBe(1);
    expect(await count(`select count(*) n from payments where id = '${pay.id}' and status = 'paid'`)).toBe(1);
  });
});

describe("sendPaymentReminder", () => {
  it("sends the method's wording, logs it, and fails closed", async () => {
    const { order, user, pay, staff } = await seed();
    const sendLink = vi.fn(async () => {});
    await expect(sendPaymentReminder(h.db, { ...staff, visible: [] }, order.id, pay.id, { cfg, sendLink })).rejects.toThrow("Payment not found");
    await expect(sendPaymentReminder(h.db, { ...staff, visible: ["org_other"] }, order.id, pay.id, { cfg, sendLink })).rejects.toThrow("Payment not found");
    expect(sendLink).not.toHaveBeenCalled();
    await sendPaymentReminder(h.db, staff, order.id, pay.id, { cfg, sendLink });
    expect(sendLink).toHaveBeenCalledWith(user.email, expect.objectContaining({ amount: expect.stringContaining("123.45"), action: "Upload payment screenshot", instructions: expect.stringContaining("to pay@x.ca") }), undefined);
    expect(await count(`select count(*) n from order_activities where order_id = '${order.id}' and type = 'note'`)).toBe(1);
    const paid = await seed({ status: "paid" });
    await expect(sendPaymentReminder(h.db, paid.staff, paid.order.id, paid.pay.id, { cfg, sendLink })).rejects.toThrow("Only an unpaid");
  });
});

describe("reads", () => {
  it("claim context is scoped to the owner or the viewer's clients", async () => {
    const { order, user, pay, staff } = await seed();
    const mine = await getClaimPaymentContext(h.db, { kind: "customer", userId: user.id }, pay.id, cfg);
    expect(mine).toMatchObject({ paymentPublicId: pay.id, orderPublicId: order.id, amount: "123.45", payeeHandle: "pay@x.ca", requireProof: true });
    expect(await getClaimPaymentContextForOrder(h.db, staff, order.id, cfg)).toEqual(mine);
    expect(await getClaimPaymentContext(h.db, { kind: "customer", userId: "usr_other" }, pay.id, cfg)).toBeNull();
    expect(await getClaimPaymentContextForOrder(h.db, { ...staff, visible: [] }, order.id, cfg)).toBeNull();
  });

  it("order payment statuses skip add-ons", async () => {
    const { order, pay } = await seed({ status: "paid" });
    await h.db.insert(schema.payments).values({ orderId: order.id, method: "etransfer", status: "awaiting_payment", amount: "1.00", addonRequest: { selections: [] } } as never);
    const map = await orderPaymentStatuses(h.db, [order.id]);
    expect(map.get(order.id)).toEqual([pay.status]);
    expect(paidStatusOf(map.get(order.id))).toBe("paid");
    expect((await orderPaymentStatuses(h.db, [])).size).toBe(0);
  });

  it("card checkout context prefills from the user row", async () => {
    const { user } = await seed();
    const ctx = await cardCheckoutContext(h.db, user.id, "AB");
    expect(ctx).toMatchObject({ publishableKey: "pk", savedCards: [], prefill: { email: user.email }, feeNote: "+2.4% fee on credit cards" });
    expect((await cardCheckoutContext(h.db, user.id, "QC")).feeNote).toBeNull();
  });
});
