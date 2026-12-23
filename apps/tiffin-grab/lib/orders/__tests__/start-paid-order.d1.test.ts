import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ValidationError } from "@foundry/commons";
import { sql } from "drizzle-orm";
import * as schema from "@/db/d1/schema";
import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import { ordersMissingDeliveries } from "@/db/d1/spike/flows";
import { startPaidStripeOrder, type StartDeps } from "../start-paid-order.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h?.close(); });

const n = async (q: string) => (await h.d1.prepare(q).first<{ n: number }>())!.n;

// Same shape as the real rule: the customer must not already have a running plan of this category.
function deps(over: Partial<StartDeps> = {}) {
  const scheduled: string[] = [];
  const base: StartDeps & { scheduled: string[] } = {
    scheduled,
    foodCategory: async () => "indian",
    startDateFor: async (_db, o) => o.startDate,
    assertStartable: async (db, o) => {
      await new Promise((r) => setTimeout(r, 15));
      const [other] = await db.all<{ id: string }>(sql`SELECT id FROM orders WHERE user_id = ${o.userId} AND id != ${o.id} AND status IN ('active','paused') LIMIT 1`);
      if (other) throw new ValidationError("You already have a plan running");
    },
    scheduleDeliveries: async (_db, o) => { scheduled.push(o.id); },
    flag: vi.fn(async () => {}),
    ...over,
  };
  return base as StartDeps & { scheduled: string[]; flag: ReturnType<typeof vi.fn> };
}

async function pendingOrder(status: "pending" | "cancelled" = "pending") {
  const { order } = await seedOrder(h.db, status);
  return order;
}

describe("startPaidStripeOrder", () => {
  it("starts a pending order once: one activity, deliveries scheduled once, under 5 concurrent calls", async () => {
    const order = await pendingOrder();
    const d = deps();
    const out = await Promise.all(Array.from({ length: 5 }, () => startPaidStripeOrder(h.db, order, null, d)));
    expect(out.filter((r) => r.started)).toHaveLength(1);
    expect(d.scheduled).toEqual([order.id]);
    expect(await n(`select count(*) n from order_activities where order_id = '${order.id}' and type = 'activated'`)).toBe(1);
    expect(await n(`select count(*) n from orders where id = '${order.id}' and status = 'active'`)).toBe(1);
  });

  it("two pending orders of one customer: exactly one starts, the other is flagged and stays pending", async () => {
    const a = await pendingOrder();
    const [b] = await h.db.insert(schema.orders).values({ ...a, id: undefined as never, deploymentId: `D-${Math.random()}`, status: "pending" } as never).returning();
    const d = deps();
    const out = await Promise.all([startPaidStripeOrder(h.db, a, null, d), startPaidStripeOrder(h.db, b!, null, d)]);
    expect(out.filter((r) => r.started)).toHaveLength(1);
    expect(await n(`select count(*) n from orders where user_id = '${a.userId}' and status = 'active'`)).toBe(1);
    expect(await n(`select count(*) n from orders where user_id = '${a.userId}' and status = 'pending'`)).toBe(1);
  });

  it("paid on a cancelled order: flagged once however often it is called, never started", async () => {
    const order = await pendingOrder("cancelled");
    const d = deps();
    for (let i = 0; i < 3; i++) expect((await startPaidStripeOrder(h.db, order, null, d)).started).toBe(false);
    expect(await n(`select count(*) n from order_activities where order_id = '${order.id}' and note like 'Paid on a cancelled%'`)).toBe(1);
    expect(d.scheduled).toEqual([]);
  });

  it("a start that cannot happen leaves the order pending with a note", async () => {
    const order = await pendingOrder();
    const d = deps({ assertStartable: async () => { throw new ValidationError("closed on that day"); } });
    expect(await startPaidStripeOrder(h.db, order, null, d)).toEqual({ started: false, reason: "closed on that day" });
    expect(await n(`select count(*) n from orders where id = '${order.id}' and status = 'pending'`)).toBe(1);
    expect(d.flag).toHaveBeenCalledTimes(1);
  });

  it("a crash after the flip leaves an active order with no deliveries, and the sweep finds it", async () => {
    const order = await pendingOrder();
    const d = deps({ scheduleDeliveries: async () => { throw new Error("worker died"); } });
    await expect(startPaidStripeOrder(h.db, order, null, d)).rejects.toThrow("worker died");
    const missing = await ordersMissingDeliveries(h.db);
    expect(missing.map((m) => m.id)).toContain(order.id);
    const again = await startPaidStripeOrder(h.db, order, null, deps());
    expect(again.started).toBe(false);
  });

  it("an order cancelled between the first look and the flip is flagged, not silently dropped", async () => {
    const order = await pendingOrder();
    const d = deps({ startDateFor: async (_db: unknown, o: { id: string; startDate: string }) => { await h.d1.exec(`update orders set status = 'cancelled' where id = '${o.id}'`); return o.startDate; } });
    expect(await startPaidStripeOrder(h.db, order, null, d)).toEqual({ started: false, reason: "order is cancelled" });
    expect(await n(`select count(*) n from order_activities where order_id = '${order.id}' and note like 'Paid on a cancelled%'`)).toBe(1);
    expect(d.flag).toHaveBeenCalledTimes(1);
  });

  it("a busy start lease throws so the step is retried, never a quiet not-started", async () => {
    const order = await pendingOrder();
    const { acquireLease, releaseLease } = await import("@/lib/runtime/lease.d1");
    const key = `plan-start:${order.userId}:indian`;
    await acquireLease(key, "other", 60_000);
    await expect(startPaidStripeOrder(h.db, order, null, deps())).rejects.toThrow("will retry");
    await releaseLease(key, "other");
  });

  it("the lease is released after a failure so the next start is not blocked", async () => {
    const order = await pendingOrder();
    await expect(startPaidStripeOrder(h.db, order, null, deps({ startDateFor: async () => { throw new Error("boom"); } }))).rejects.toThrow("boom");
    expect((await startPaidStripeOrder(h.db, order, null, deps())).started).toBe(true);
  });
});
