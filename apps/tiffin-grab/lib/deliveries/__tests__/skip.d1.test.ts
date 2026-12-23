import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/db/d1/schema";
import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import { withOrderLock, OrderBusyError } from "@/lib/orders/order-lock.d1";
import { skipDelivery } from "../skip.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h?.close(); });

const n = async (q: string) => (await h.d1.prepare(q).first<{ n: number }>())!.n;

async function seedDelivery(over: Record<string, unknown> = {}) {
  const s = await seedOrder(h.db, "active");
  const [d] = await h.db.insert(schema.deliveries).values({ orderId: s.order.id, organizationId: s.org.id, deliveryDate: "2030-01-07", cutoffAt: Date.now() + 86_400_000, status: "scheduled", ...over } as never).returning();
  return { ...s, d: d! };
}

describe("skipDelivery", () => {
  it("five concurrent skips: one wins, one note, the rest are refused", async () => {
    const { d } = await seedDelivery();
    const out = await Promise.allSettled(Array.from({ length: 5 }, () => skipDelivery(h.db, d.id, null)));
    expect(out.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await n(`select count(*) n from order_activities where delivery_id = '${d.id}' and type = 'skipped'`)).toBe(1);
    expect(await n(`select count(*) n from deliveries where id = '${d.id}' and status = 'skipped'`)).toBe(1);
  });

  it("refuses after cutoff unless bypassed, and refuses a make-up", async () => {
    const late = await seedDelivery({ cutoffAt: Date.now() - 1000 });
    await expect(skipDelivery(h.db, late.d.id, null)).rejects.toThrow("locked");
    await skipDelivery(h.db, late.d.id, null, { bypassCutoffLock: true });
    const orig = await seedDelivery();
    const mk = await seedDelivery({ makeupForDeliveryId: orig.d.id });
    await expect(skipDelivery(h.db, mk.d.id, null)).rejects.toThrow("make-up");
  });

  it("an unknown delivery is refused and a failed skip writes no note", async () => {
    await expect(skipDelivery(h.db, "del_nope", null)).rejects.toThrow("Delivery not found");
    const { d } = await seedDelivery({ status: "paused" });
    await expect(skipDelivery(h.db, d.id, null)).rejects.toThrow("Cannot skip a paused");
    expect(await n(`select count(*) n from order_activities where delivery_id = '${d.id}'`)).toBe(0);
  });
});

describe("withOrderLock", () => {
  it("serialises two holders and gives up with OrderBusyError when held too long", async () => {
    const order: number[] = [];
    await Promise.all([1, 2].map((i) => withOrderLock("ord_lock", async () => { order.push(i); await new Promise((r) => setTimeout(r, 30)); order.push(i); })));
    expect(order[0]).toBe(order[1]);
    expect(order[2]).toBe(order[3]);
    const { acquireLease } = await import("@/lib/runtime/lease.d1");
    await acquireLease("order:ord_held", "someone", 60_000);
    const t0 = Date.now();
    await expect(withOrderLock("ord_held", async () => 1)).rejects.toBeInstanceOf(OrderBusyError);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(9_000);
  }, 20_000);
});
