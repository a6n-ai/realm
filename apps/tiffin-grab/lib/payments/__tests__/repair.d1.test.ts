import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as schema from "@/db/d1/schema";
import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import type { SettleDeps } from "../d1-seams";
import { repairPaymentEffects } from "../repair.d1";
import { verifyPayment } from "../verify.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h?.close(); });

const n = async (q: string) => (await h.d1.prepare(q).first<{ n: number }>())!.n;
const OLD = () => Date.now() - 600_000;

function deps(over: { notifyApproved?: ReturnType<typeof vi.fn>; decide?: ReturnType<typeof vi.fn> } = {}) {
  return {
    verify: {
      start: { foodCategory: async () => "indian", startDateFor: async (_db: unknown, o: { startDate: string }) => o.startDate, assertStartable: async () => {}, scheduleDeliveries: vi.fn(async () => {}), flag: vi.fn(async () => {}) },
      loadCoupon: async () => null,
      awardConfigs: async () => ({
        coins: { pct: 2.5, cap: null, rate: 0.01, currency: "CAD" },
        referral: { mode: "flat" as const, referrerValue: 0, friendValue: 0, maxPerReferrer: null, rate: null, walletCap: null },
      }),
      shiftMissedDeliveries: vi.fn(async () => {}),
      notifyApproved: over.notifyApproved ?? vi.fn(async () => {}),
    },
    addon: { decide: over.decide ?? vi.fn(async () => ({ kind: "not_applied", why: "test" })), refund: vi.fn(async () => {}), flag: vi.fn(async () => {}) },
  };
}

async function seedPay(orderStatus: "pending" | "active", over: Partial<typeof schema.payments.$inferInsert> = {}) {
  const { order, org } = await seedOrder(h.db, orderStatus);
  const [pay] = await h.db.insert(schema.payments).values({ orderId: order.id, organizationId: org.id, method: "stripe", status: "awaiting_payment", amount: "200.00", surchargeAmount: "0.00", ...over } as never).returning();
  return { order, pay: pay! };
}

describe("repairPaymentEffects", () => {
  it("finishes a payment whose capture landed but whose steps did not", async () => {
    const { order, pay } = await seedPay("pending");
    const broken = deps({ notifyApproved: vi.fn().mockRejectedValue(new Error("down")) });
    await expect(verifyPayment(h.db, pay.id, broken.verify as never, { fromProvider: true })).rejects.toThrow("down");
    await h.d1.exec(`update payments set captured_at = ${OLD()} where id = '${pay.id}'`);
    expect(await n(`select count(*) n from payment_effects where payment_id = '${pay.id}'`)).toBeLessThan(8);

    const good = deps();
    const out = await repairPaymentEffects(h.db, good as unknown as SettleDeps);
    expect(out.resumed).toContain(pay.id);
    expect(await n(`select count(*) n from payment_effects where payment_id = '${pay.id}'`)).toBe(8);
    expect(good.verify.notifyApproved).toHaveBeenCalledTimes(1);
    expect(good.verify.start.scheduleDeliveries).not.toHaveBeenCalled();
    expect(await n(`select count(*) n from orders where id = '${order.id}' and status = 'active'`)).toBe(1);
    expect((await repairPaymentEffects(h.db, good as unknown as SettleDeps)).resumed).not.toContain(pay.id);
  });

  it("resumes a captured add-on payment through the add-on settle, and a failing one is logged, not thrown", async () => {
    const addonRequest = { selections: [], openTiffins: 10, amountDue: 30, taxes: [] };
    const ok = await seedPay("active", { status: "paid", capturedAt: OLD(), addonRequest } as never);
    const bad = await seedPay("active", { status: "paid", capturedAt: OLD(), addonRequest } as never);
    const staffRecorded = await seedPay("active", { status: "paid", capturedAt: OLD(), addonRequest } as never);
    for (const x of [ok, bad]) await h.d1.exec(`insert into payment_effects (id, payment_id, step, done_at) values ('pfx_cap_${x.pay.id}', '${x.pay.id}', 'captured:d1', 1)`);
    const d = deps({ decide: vi.fn(async (_db: unknown, p: { id: string }) => { if (p.id === bad.pay.id) throw new Error("boom"); return { kind: "not_applied", why: "test" }; }) });
    const out = await repairPaymentEffects(h.db, d as unknown as SettleDeps);
    expect(out.resumed).toContain(ok.pay.id);
    expect(out.failed).toContain(bad.pay.id);
    expect([...out.resumed, ...out.failed]).not.toContain(staffRecorded.pay.id);
    expect(await n(`select count(*) n from payment_effects where payment_id = '${ok.pay.id}' and step in ('addon_decide','addon_flag','addon_refund')`)).toBe(3);
    expect(d.addon.flag).toHaveBeenCalledWith(expect.anything(), ok.order.id, expect.any(String), `addon_not_applied:${ok.pay.id}`);
  });
});
