import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import * as schema from "@/db/d1/schema";
import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import { applyOnce } from "@/lib/payments/settle.d1";
import { addonPaymentsToResume, settleAddonPayment, type AddonDecision, type AddonDeps } from "../addon-settle.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h?.close(); });

const n = async (q: string) => (await h.d1.prepare(q).first<{ n: number }>())!.n;

async function seedAddon(over: Partial<typeof schema.payments.$inferInsert> = {}) {
  const { order, org } = await seedOrder(h.db, "active");
  const [pay] = await h.db.insert(schema.payments).values({ orderId: order.id, organizationId: org.id, method: "stripe", status: "awaiting_payment", amount: "30.00", providerRef: `pi_${order.id}`, addonRequest: { selections: [], openTiffins: 10, amountDue: 30, taxes: [] }, expiresAt: Date.now() + 1000, ...over } as never).returning();
  return { order, pay: pay! };
}

const applyDecision = (orderId: string, refundCents = 0): AddonDecision => ({
  kind: "apply",
  refundCents,
  note: "Add-ons added for the remaining 10 tiffins",
  writes: (marker) => [
    { sql: `UPDATE orders SET total = total + 3000 WHERE id = ?1 AND EXISTS (SELECT 1 FROM payment_effects WHERE id = ?2)`, params: [orderId, marker] },
    { sql: `INSERT INTO order_addons (id, created_at, order_id, addon_key, addon_name, category, plan_id, tu_amount, price_per_tiffin, qty, amount) SELECT ?1, ?2, ?3, 'k', 'Extra', 'c', plan_id, 0, 300, 1, 3000 FROM orders WHERE id = ?3 AND EXISTS (SELECT 1 FROM payment_effects WHERE id = ?4)`, params: [`oad_${crypto.randomUUID().slice(0, 12)}`, Date.now(), orderId, marker] },
  ],
});

function deps(decide: AddonDeps["decide"]) {
  return { decide: vi.fn(decide), refund: vi.fn(async () => {}), flag: vi.fn(async () => {}) };
}

describe("settleAddonPayment", () => {
  it("five concurrent settles apply once: total up once, one order_addons row, one decision, refund asked once", async () => {
    const { order, pay } = await seedAddon();
    const before = await n(`select total n from orders where id = '${order.id}'`);
    const d = deps(async () => applyDecision(order.id, 500));
    const out = await Promise.all(Array.from({ length: 5 }, () => settleAddonPayment(h.db, pay.id, d, { providerEventId: null })));
    expect(out).toContain("applied");
    expect(await n(`select total n from orders where id = '${order.id}'`)).toBe(before + 3000);
    expect(await n(`select count(*) n from order_addons where order_id = '${order.id}'`)).toBe(1);
    expect(d.refund).toHaveBeenCalledTimes(1);
    expect(d.refund).toHaveBeenCalledWith(pay.id, 500, expect.any(String));
    expect(await n(`select count(*) n from ledger_entries where payment_id = '${pay.id}' and type = 'payment'`)).toBe(1);
  });

  it("a replay after completion is already_paid and changes nothing", async () => {
    const { order, pay } = await seedAddon();
    const d = deps(async () => applyDecision(order.id));
    await settleAddonPayment(h.db, pay.id, d, { providerEventId: null });
    expect(await settleAddonPayment(h.db, pay.id, d, { providerEventId: null })).toBe("already_paid");
    expect(d.decide).toHaveBeenCalledTimes(1);
    expect(await n(`select count(*) n from order_addons where order_id = '${order.id}'`)).toBe(1);
  });

  it("a crash before the refund request is finished by the retry without applying twice", async () => {
    const { order, pay } = await seedAddon();
    const d = deps(async () => applyDecision(order.id, 700));
    d.refund.mockRejectedValueOnce(new Error("stripe down"));
    await expect(settleAddonPayment(h.db, pay.id, d, { providerEventId: null })).rejects.toThrow("stripe down");
    await settleAddonPayment(h.db, pay.id, d, { providerEventId: null });
    expect(d.refund).toHaveBeenCalledTimes(2);
    expect(d.decide).toHaveBeenCalledTimes(1);
    expect(await n(`select count(*) n from order_addons where order_id = '${order.id}'`)).toBe(1);
  });

  it("a void link is recorded and flagged, never applied", async () => {
    const { order, pay } = await seedAddon({ status: "rejected", expiresAt: 0 });
    const d = deps(async () => applyDecision(order.id));
    expect(await settleAddonPayment(h.db, pay.id, d, { providerEventId: null })).toBe("not_applied");
    expect(d.decide).not.toHaveBeenCalled();
    expect(d.flag).toHaveBeenCalledTimes(1);
    expect(await n(`select count(*) n from order_addons where order_id = '${order.id}'`)).toBe(0);
  });

  it("two different decisions for one payment cannot both be recorded; the second applies nothing", async () => {
    const { order, pay } = await seedAddon();
    const w = (marker: string) => [{ sql: `UPDATE orders SET total = total + 1 WHERE id = ?1 AND EXISTS (SELECT 1 FROM payment_effects WHERE id = ?2)`, params: [order.id, marker] }];
    const before = await n(`select total n from orders where id = '${order.id}'`);
    const out = await Promise.all([applyOnce(h.db, pay.id, "decision:applied:0", w, "decision:"), applyOnce(h.db, pay.id, "decision:refund_all:3000", w, "decision:")]);
    expect(out.filter(Boolean)).toHaveLength(1);
    expect(await n(`select total n from orders where id = '${order.id}'`)).toBe(before + 1);
  });

  it("a not-applied decision whose alert failed is re-alerted on retry", async () => {
    const { pay } = await seedAddon({ status: "rejected", expiresAt: 0 });
    const d = deps(async () => { throw new Error("unused"); });
    d.flag.mockRejectedValueOnce(new Error("relay down"));
    await expect(settleAddonPayment(h.db, pay.id, d, { providerEventId: null })).rejects.toThrow("relay down");
    await settleAddonPayment(h.db, pay.id, d, { providerEventId: null });
    expect(d.flag).toHaveBeenCalledTimes(2);
  });

  it("refund_all asks Stripe for the whole charge once and applies nothing", async () => {
    const { order, pay } = await seedAddon();
    const d = deps(async () => ({ kind: "refund_all", why: "no tiffins left", cents: 3000 }));
    await Promise.all([1, 2].map(() => settleAddonPayment(h.db, pay.id, d, { providerEventId: null })));
    await settleAddonPayment(h.db, pay.id, d, { providerEventId: null });
    expect(d.refund).toHaveBeenCalledTimes(1);
    expect(await n(`select count(*) n from order_addons where order_id = '${order.id}'`)).toBe(0);
  });

  // A decision made from the order as it was read: the guard aborts the whole batch (marker claim included) if the order moved since.
  const guarded = (orderId: string, total: number): AddonDecision => ({
    kind: "apply", refundCents: 0, note: null,
    writes: (marker) => [
      { sql: `SELECT CASE WHEN EXISTS (SELECT 1 FROM orders WHERE id = ? AND total = ?) THEN 1 ELSE abs(-9223372036854775808) END`, params: [orderId, total] },
      { sql: `UPDATE orders SET total = total + 3000 WHERE id = ?1 AND EXISTS (SELECT 1 FROM payment_effects WHERE id = ?2)`, params: [orderId, marker] },
    ],
  });
  const drift = (orderId: string) => h.db.run(sql`UPDATE orders SET total = total + 1 WHERE id = ${orderId}`);

  it("an order that moved after it was read is decided again, and applied once", async () => {
    const { order, pay } = await seedAddon();
    let calls = 0;
    const d = deps(async () => {
      calls++;
      const total = await n(`select total n from orders where id = '${order.id}'`);
      if (calls === 1) await drift(order.id);
      return guarded(order.id, total);
    });
    expect(await settleAddonPayment(h.db, pay.id, d, { providerEventId: null })).toBe("applied");
    expect(d.decide).toHaveBeenCalledTimes(2);
    expect(await n(`select count(*) n from payment_effects where payment_id = '${pay.id}' and step like 'decision:%'`)).toBe(1);
  });

  it("an order that keeps moving leaves the step undone, tells staff, and the resume sweep finishes it", async () => {
    const { order, pay } = await seedAddon();
    const stale = deps(async () => {
      const total = await n(`select total n from orders where id = '${order.id}'`);
      await drift(order.id);
      return guarded(order.id, total);
    });
    await expect(settleAddonPayment(h.db, pay.id, stale, { providerEventId: null })).rejects.toThrow(/overflow/i);
    expect(stale.decide).toHaveBeenCalledTimes(3);
    expect(stale.flag).toHaveBeenCalledWith(expect.anything(), order.id, expect.any(String), `addon_decide_stuck:${pay.id}`);
    expect(await addonPaymentsToResume(h.db, -1)).toContain(pay.id);
    const calm = deps(async () => guarded(order.id, await n(`select total n from orders where id = '${order.id}'`)));
    await settleAddonPayment(h.db, pay.id, calm, { providerEventId: null });
    expect(await addonPaymentsToResume(h.db, -1)).not.toContain(pay.id);
  });
});
