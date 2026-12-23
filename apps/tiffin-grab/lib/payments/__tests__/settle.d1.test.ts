import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import * as schema from "@/db/d1/schema";
import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import { capturePayment, paymentsMissingEffects, runSettleSteps } from "../settle.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h?.close(); });

const n = async (q: string) => (await h.d1.prepare(q).first<{ n: number }>())!.n;

async function seedPay(over: Partial<typeof schema.payments.$inferInsert> = {}, orderStatus: "pending" | "active" = "pending") {
  const { order, org, user } = await seedOrder(h.db, orderStatus);
  const [pay] = await h.db.insert(schema.payments).values({ orderId: order.id, organizationId: org.id, method: "stripe", status: "awaiting_payment", amount: "50.00", surchargeAmount: "1.50", providerRef: `pi_${order.id}`, ...over }).returning();
  return { order, user, pay: pay! };
}

describe("capturePayment", () => {
  it("five concurrent captures: one winner, one ledger row of amount plus surcharge, one activity", async () => {
    const { pay, user } = await seedPay();
    const out = await Promise.all(Array.from({ length: 5 }, (_, i) => capturePayment(h.db, pay.id, { fromProvider: true, providerEventId: i === 0 ? "evt_cap_1" : null })));
    expect(out.filter((r) => r.won)).toHaveLength(1);
    const rows = (await h.d1.prepare(`select amount, user_id, direction from ledger_entries where payment_id = '${pay.id}' and type = 'payment'`).all<{ amount: number; user_id: string; direction: string }>()).results;
    expect(rows).toEqual([{ amount: 5150, user_id: user.id, direction: "credit" }]);
    expect(await n(`select count(*) n from order_activities where order_id = '${pay.orderId}' and type = 'payment_verified'`)).toBe(1);
    const [row] = await h.db.select().from(schema.payments).where(eq(schema.payments.id, pay.id));
    expect(row!.status).toBe("paid");
    expect(row!.capturedAt).not.toBeNull();
  });

  it("an already paid payment returns not-won and writes nothing", async () => {
    const { pay } = await seedPay({ status: "paid" });
    expect((await capturePayment(h.db, pay.id, { fromProvider: true })).won).toBe(false);
    expect(await n(`select count(*) n from ledger_entries where payment_id = '${pay.id}'`)).toBe(0);
  });

  it("a card payment needs the provider; a rejected row settles only from the provider", async () => {
    const { pay } = await seedPay();
    await expect(capturePayment(h.db, pay.id)).rejects.toThrow("Card payments settle automatically");
    const cash = await seedPay({ method: "cash", status: "rejected", surchargeAmount: "0.00" });
    await expect(capturePayment(h.db, cash.pay.id)).rejects.toThrow("cannot be verified from status rejected");
    const card = await seedPay({ status: "rejected" });
    expect((await capturePayment(h.db, card.pay.id, { fromProvider: true })).won).toBe(true);
  });

  it("a replayed provider event id never books a second ledger row", async () => {
    const a = await seedPay();
    await capturePayment(h.db, a.pay.id, { fromProvider: true, providerEventId: "evt_dup_cap" });
    const b = await seedPay();
    await expect(capturePayment(h.db, b.pay.id, { fromProvider: true, providerEventId: "evt_dup_cap" })).rejects.toThrow();
    const [row] = await h.db.select().from(schema.payments).where(eq(schema.payments.id, b.pay.id));
    expect(row!.status).toBe("awaiting_payment");
  });
});

describe("runSettleSteps", () => {
  const mk = (log: string[], failOn?: string) => ["coupons", "coins", "start", "notice"].map((name) => ({
    name,
    run: async () => { if (name === failOn) throw new Error(`${name} failed`); log.push(name); },
  }));

  it("runs steps in order once; a second run does nothing", async () => {
    const { pay } = await seedPay({ status: "paid" });
    const log: string[] = [];
    expect(await runSettleSteps(h.db, pay.id, mk(log))).toBe(true);
    expect(await runSettleSteps(h.db, pay.id, mk(log))).toBe(true);
    expect(log).toEqual(["coupons", "coins", "start", "notice"]);
  });

  it("a failing step stops the run and the retry resumes at it without redoing finished steps", async () => {
    const { pay } = await seedPay({ status: "paid" });
    const log: string[] = [];
    await expect(runSettleSteps(h.db, pay.id, mk(log, "start"))).rejects.toThrow("start failed");
    expect(log).toEqual(["coupons", "coins"]);
    await runSettleSteps(h.db, pay.id, mk(log));
    expect(log).toEqual(["coupons", "coins", "start", "notice"]);
  });

  it("concurrent runners: each step runs once and the loser reports not done", async () => {
    const { pay } = await seedPay({ status: "paid" });
    const log: string[] = [];
    const slow = ["a", "b"].map((name) => ({ name, run: async () => { await new Promise((r) => setTimeout(r, 30)); log.push(name); } }));
    const out = await Promise.all([runSettleSteps(h.db, pay.id, slow), runSettleSteps(h.db, pay.id, slow), runSettleSteps(h.db, pay.id, slow)]);
    expect(out.filter(Boolean)).toHaveLength(1);
    expect(log).toEqual(["a", "b"]);
  });

  it("a refund that lands mid-run stops the remaining steps", async () => {
    const { pay } = await seedPay();
    const log: string[] = [];
    const steps = [
      { name: "a", run: async () => { log.push("a"); await h.d1.exec(`update payments set status = 'refunded' where id = '${pay.id}'`); } },
      { name: "b", run: async () => { log.push("b"); } },
    ];
    await h.d1.exec(`update payments set status = 'paid' where id = '${pay.id}'`);
    expect(await runSettleSteps(h.db, pay.id, steps)).toBe(false);
    expect(log).toEqual(["a"]);
  });

  it("a lapsed lease stops the run before the next step", async () => {
    const { pay } = await seedPay({ status: "paid" });
    const log: string[] = [];
    const steps = [
      { name: "a", run: async () => { log.push("a"); await h.d1.exec(`update runtime_leases set holder = 'someone-else' where key = 'settle:${pay.id}'`); } },
      { name: "b", run: async () => { log.push("b"); } },
    ];
    expect(await runSettleSteps(h.db, pay.id, steps)).toBe(false);
    expect(log).toEqual(["a"]);
  });

  it("the sweep lists paid payments with unfinished steps and skips finished ones", async () => {
    const stale = await seedPay({ status: "paid", capturedAt: Date.now() - 600_000 });
    const fresh = await seedPay({ status: "paid", capturedAt: Date.now() });
    const finished = await seedPay({ status: "paid", capturedAt: Date.now() - 600_000 });
    const imported = await seedPay({ status: "paid", capturedAt: Date.now() - 600_000 });
    for (const x of [stale, fresh, finished]) await h.d1.exec(`insert into payment_effects (id, payment_id, step, done_at) values ('pfx_cap_${x.pay.id}', '${x.pay.id}', 'captured:d1', 1)`);
    await runSettleSteps(h.db, finished.pay.id, [{ name: "a", run: async () => {} }, { name: "b", run: async () => {} }]);
    const missing = await paymentsMissingEffects(h.db, ["a", "b"]);
    expect(missing).toContain(stale.pay.id);
    expect(missing).not.toContain(fresh.pay.id);
    expect(missing).not.toContain(finished.pay.id);
    // Paid before D1 (imported) or recorded by staff: no capture marker, so never mistaken for lost steps.
    expect(missing).not.toContain(imported.pay.id);
  });

  it("the capture batch writes the capture marker once, for the winner only", async () => {
    const { pay } = await seedPay({ status: "awaiting_payment" });
    await Promise.all([capturePayment(h.db, pay.id, { fromProvider: true }), capturePayment(h.db, pay.id, { fromProvider: true })]);
    expect((await h.d1.prepare(`select count(*) n from payment_effects where payment_id = '${pay.id}' and step = 'captured:d1'`).first<{ n: number }>())!.n).toBe(1);
  });
});
