import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { loadCatalogSnapshotD1 } from "@/lib/catalog/load.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { settleAddonPayment } from "../addon-settle.d1";
import { applyOnce } from "@/lib/payments/settle.d1";
import { addOrderAddonsD1, cancelAddonPaymentD1, decideAddonD1, quoteOrderAddonsD1, regenerateAddonPaymentD1, type AddonAdminEnv } from "../order-addons.d1";

let h: Awaited<ReturnType<typeof openD1>>;
let k: string;
let planId: string;
const NOW = Date.UTC(2026, 11, 1);
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
  k = Math.random().toString(36).slice(2, 6);
  await h.db.insert(s.app).values({ timezone: "UTC", cutoffHour: 17, currency: "CAD", defaultCountry: "CA" } as never);
  const [plan] = await h.db.insert(s.plans).values({ key: `ap${k}`, name: "Plan", foodCategory: "tiffin" } as never).returning();
  planId = plan!.id;
  const [slot] = await h.db.insert(s.dishCategories).values({ key: `sabzi${k}`, label: "Sabzi", enabled: true } as never).returning();
  await h.db.insert(s.categoryPlans).values({ categoryId: slot!.id, planId } as never);
  await h.db.insert(s.addons).values({ key: `extra${k}`, name: "Extra sabzi", category: `sabzi${k}`, planId, pricePerTiffin: "3.00", tuAmount: "1.00", maxQty: 2, active: true } as never);
});
afterAll(async () => { bindDbForTests(null); await h.close(); });

const env = { now: NOW, loadSnapshot: async (orgId: string | null) => loadCatalogSnapshotD1(h.db, await getAppSettingsD1(h.db, NOW), orgId ?? undefined, NOW) };
const snapshot = { lineItems: [], subtotal: 100, taxLines: [], taxTotal: 0, total: 100 };

async function seed(over: { order?: object; req?: object; pay?: object } = {}) {
  const { order, org } = await seedOrder(h.db, "active");
  await h.db.update(s.orders).set({ planId, pricingSnapshot: snapshot, tiffinCount: 20, categoryCounts: { [`sabzi${k}`]: 1 }, ...over.order } as never).where(eq(s.orders.id, order.id));
  const request = { selections: [{ key: `extra${k}`, qty: 1, pricePerTiffin: 3 }], taxes: [], openTiffins: 10, amountDue: 30, ...over.req };
  const [pay] = await h.db.insert(s.payments).values({ orderId: order.id, organizationId: org.id, method: "stripe", status: "awaiting_payment", amount: "30.00", providerRef: `pi_${order.id}`, addonRequest: request, expiresAt: NOW + 1000, ...over.pay } as never).returning();
  return { order, pay: pay! };
}
const decide = (p: { id: string; orderId: string; addonRequest: unknown }) => decideAddonD1(h.db, { ...p, expiresAt: NOW + 1000 }, env);

describe("decideAddonD1", () => {
  it("applies the quoted add-on to the tiffins open now, end to end through the settle shell, once", async () => {
    const { order, pay } = await seed();
    const deps = { decide: (db: unknown, p: Parameters<typeof decide>[0]) => decide(p), refund: vi.fn(async () => {}), flag: vi.fn(async () => {}) };
    const out = await Promise.all([1, 2, 3].map(() => settleAddonPayment(h.db, pay.id, deps as never, { providerEventId: null })));
    expect(out).toContain("applied");
    const [o] = await h.db.select().from(s.orders).where(eq(s.orders.id, order.id));
    expect(o!.total).toBe("230.00"); // 200.00 + 30.00
    expect(o!.categoryCounts).toEqual({ [`sabzi${k}`]: 2 });
    expect((o!.pricingSnapshot as { total: number }).total).toBe(130);
    const rows = await h.db.select().from(s.orderAddons).where(eq(s.orderAddons.orderId, order.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ addonKey: `extra${k}`, planId, qty: 1, pricePerTiffin: "3.00", amount: "30.00" });
    expect((await h.db.select().from(s.orderActivities).where(eq(s.orderActivities.orderId, order.id))).filter((a) => /Add-ons added for the remaining 10/.test(a.note ?? ""))).toHaveLength(1);
    expect(deps.refund).not.toHaveBeenCalled();
  });

  it("fewer tiffins open than quoted: applies to those and refunds the difference", async () => {
    const { pay } = await seed({ order: { tiffinCount: 6 } });
    const d = await decide(pay as never);
    expect(d).toMatchObject({ kind: "apply", refundCents: 1200 }); // 3 × 6 = 18 applied of 30 charged
  });

  it("no tiffins left refunds the whole charge", async () => {
    const { pay } = await seed({ order: { tiffinCount: 0 } });
    expect(await decide(pay as never)).toEqual({ kind: "refund_all", why: "no tiffins left", cents: 3000 });
  });

  it("a quantity the plan can no longer take refunds everything", async () => {
    const { order, pay } = await seed({ req: { selections: [{ key: `extra${k}`, qty: 2, pricePerTiffin: 3 }] } });
    await h.db.insert(s.orderAddons).values({ orderId: order.id, addonKey: `extra${k}`, addonName: "Extra sabzi", category: `sabzi${k}`, planId, tuAmount: "1.00", pricePerTiffin: "3.00", qty: 1, amount: "30.00" } as never);
    expect(await decide(pay as never)).toMatchObject({ kind: "refund_all", cents: 3000 });
  });

  it("a plan that is no longer running keeps the money and flags a refund", async () => {
    const { pay } = await seed({ order: { status: "cancelled" } });
    expect(await decide(pay as never)).toEqual({ kind: "not_applied", why: "order cancelled" });
  });

  it("an add-on that is gone keeps the money and flags a refund", async () => {
    const { pay } = await seed({ req: { selections: [{ key: "nope", qty: 1, pricePerTiffin: 3 }] } });
    expect(await decide(pay as never)).toMatchObject({ kind: "not_applied", why: "Add-on not available: nope" });
  });
});

const methods = [
  { id: "cash", kind: "manual", enabled: true, label: "Cash", taxes: [], requireProof: false },
  { id: "etransfer", kind: "manual", enabled: true, label: "e-Transfer", taxes: [], requireProof: true },
  { id: "stripe", kind: "online", enabled: true, label: "Card", taxes: [] },
];
const admin = (over: Partial<AddonAdminEnv> = {}): AddonAdminEnv => ({
  loadSnapshot: env.loadSnapshot, now: () => NOW, paymentConfig: async () => ({ methods }) as never,
  tax: { provinceTaxes: async () => ({}), stripeTax: async () => null } as never,
  cancelOpenIntent: async () => "none", ...over,
});
const pick = () => [{ key: `extra${k}`, qty: 1 }];
// A plan that was paid: add-on money is only ever recorded on one.
const paidPlan = async () => {
  const { order, org } = await seedOrder(h.db, "active");
  await h.db.update(s.orders).set({ planId, pricingSnapshot: snapshot, tiffinCount: 20, categoryCounts: { [`sabzi${k}`]: 1 } } as never).where(eq(s.orders.id, order.id));
  await h.db.insert(s.payments).values({ orderId: order.id, organizationId: org.id, method: "cash", status: "paid", amount: "200.00" } as never);
  return order;
};

describe("staff add-on paths", () => {
  it("a quote prices the add-on on the tiffins open now and writes nothing", async () => {
    const order = await paidPlan();
    const q = await quoteOrderAddonsD1(h.db, admin(), order.id, pick(), "cash");
    expect(q).toMatchObject({ openTiffins: 20, addonSubtotal: 60, amountDue: 63, newTotal: 263 });
    expect(await h.db.select().from(s.orderAddons).where(eq(s.orderAddons.orderId, order.id))).toHaveLength(0);
  });

  it("recording cash applies the add-on and the paid payment, ledger credit and log in one batch", async () => {
    const order = await paidPlan();
    const r = await addOrderAddonsD1(h.db, admin(), order.id, { selections: pick(), methodId: "cash", expectedAmountDue: 63 }, null);
    expect(r.paymentId).toBeTruthy();
    const [o] = await h.db.select().from(s.orders).where(eq(s.orders.id, order.id));
    expect(o).toMatchObject({ total: "263.00", categoryCounts: { [`sabzi${k}`]: 2 } });
    expect((o!.pricingSnapshot as { total: number }).total).toBe(163);
    expect(await h.db.select().from(s.orderAddons).where(eq(s.orderAddons.orderId, order.id))).toHaveLength(1);
    expect((await h.db.select().from(s.payments).where(eq(s.payments.id, r.paymentId!)))[0]).toMatchObject({ status: "paid", amount: "63.00", method: "cash" });
    expect(await h.db.select().from(s.ledgerEntries).where(eq(s.ledgerEntries.paymentId, r.paymentId!))).toHaveLength(1);
  });

  it("a changed amount is refused and writes nothing; a method that needs proof refuses without it", async () => {
    const order = await paidPlan();
    await expect(addOrderAddonsD1(h.db, admin(), order.id, { selections: pick(), methodId: "cash", expectedAmountDue: 62 }, null)).rejects.toThrow("The amount changed");
    await expect(addOrderAddonsD1(h.db, admin(), order.id, { selections: pick(), methodId: "etransfer", expectedAmountDue: 63 }, null)).rejects.toThrow("Attach the payment screenshot");
    expect(await h.db.select().from(s.orderAddons).where(eq(s.orderAddons.orderId, order.id))).toHaveLength(0);
    expect((await h.db.select().from(s.orders).where(eq(s.orders.id, order.id)))[0]!.total).toBe("200.00");
  });

  it("a plan with no paid payment cannot take add-on money", async () => {
    const { order } = await seed();
    await h.db.delete(s.payments).where(eq(s.payments.orderId, order.id));
    await expect(quoteOrderAddonsD1(h.db, admin(), order.id, pick(), "cash")).rejects.toThrow("no confirmed payment");
  });

  it("Stripe makes an awaiting link that carries the request and applies nothing; cancel voids it; a second cancel is refused", async () => {
    const order = await paidPlan();
    const r = await addOrderAddonsD1(h.db, admin(), order.id, { selections: pick(), methodId: "stripe", expectedAmountDue: 63 }, null);
    const [link] = await h.db.select().from(s.payments).where(eq(s.payments.id, r.paymentId!));
    expect(link).toMatchObject({ status: "awaiting_payment", method: "stripe", amount: "63.00" });
    expect((link!.addonRequest as { openTiffins: number }).openTiffins).toBe(20);
    expect(link!.expiresAt).toBeGreaterThan(NOW);
    expect((await h.db.select().from(s.orders).where(eq(s.orders.id, order.id)))[0]!.total).toBe("200.00");
    await cancelAddonPaymentD1(h.db, admin(), r.paymentId!, null);
    expect((await h.db.select().from(s.payments).where(eq(s.payments.id, r.paymentId!)))[0]).toMatchObject({ status: "rejected", expiresAt: 0 });
    await expect(cancelAddonPaymentD1(h.db, admin(), r.paymentId!, null)).rejects.toThrow("no longer open");
  });

  it("a link whose card may be mid-payment cannot be cancelled", async () => {
    const order = await paidPlan();
    const r = await addOrderAddonsD1(h.db, admin(), order.id, { selections: pick(), methodId: "stripe", expectedAmountDue: 63 }, null);
    await h.db.update(s.payments).set({ providerRef: "pi_1" } as never).where(eq(s.payments.id, r.paymentId!));
    await expect(cancelAddonPaymentD1(h.db, admin({ cancelOpenIntent: async () => "in_flight" }), r.paymentId!, null)).rejects.toThrow("in progress");
    expect((await h.db.select().from(s.payments).where(eq(s.payments.id, r.paymentId!)))[0]!.status).toBe("awaiting_payment");
  });

  it("an expired link is regenerated: the old row is void and a new one is priced for today", async () => {
    const order = await paidPlan();
    const r = await addOrderAddonsD1(h.db, admin(), order.id, { selections: pick(), methodId: "stripe", expectedAmountDue: 63 }, null);
    await expect(regenerateAddonPaymentD1(h.db, admin(), r.paymentId!, null)).rejects.toThrow("has not expired");
    await h.db.update(s.payments).set({ expiresAt: NOW - 1 } as never).where(eq(s.payments.id, r.paymentId!));
    const next = await regenerateAddonPaymentD1(h.db, admin(), r.paymentId!, null);
    expect(next.amountDue).toBe(63);
    expect((await h.db.select().from(s.payments).where(eq(s.payments.id, r.paymentId!)))[0]).toMatchObject({ status: "rejected", expiresAt: 0 });
    expect((await h.db.select().from(s.payments).where(eq(s.payments.id, next.paymentId)))[0]).toMatchObject({ status: "awaiting_payment" });
  });
});

describe("a decision made from a stale order is not written", () => {
  it("if the order moved after the decision, the batch aborts with the marker claim and a re-decide applies cleanly", async () => {
    const { order, pay } = await seed();
    const d = await decide(pay as never);
    if (d.kind !== "apply") throw new Error("expected apply");
    await h.db.update(s.orders).set({ total: "999.00", updatedAt: NOW + 5 } as never).where(eq(s.orders.id, order.id));
    await expect(applyOnce(h.db, pay.id, "decision:applied:0", (m) => d.writes(m), "decision:")).rejects.toThrow();
    expect(await h.db.select().from(s.orderAddons).where(eq(s.orderAddons.orderId, order.id))).toHaveLength(0);
    expect((await h.db.select().from(s.paymentEffects).where(eq(s.paymentEffects.paymentId, pay.id)))).toHaveLength(0);
    const again = await decide(pay as never);
    await applyOnce(h.db, pay.id, "decision:applied:0", (m) => (again as Extract<typeof again, { kind: "apply" }>).writes(m), "decision:");
    expect((await h.db.select().from(s.orders).where(eq(s.orders.id, order.id)))[0]!.total).toBe("1029.00");
  });
});
