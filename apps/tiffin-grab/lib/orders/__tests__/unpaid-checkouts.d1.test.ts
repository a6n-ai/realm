import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as schema from "@/db/d1/schema";
import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import { acquireLease } from "@/lib/runtime/lease.d1";
import { cancelOrderAndOpenPayments, cancelUnpaidCheckouts, expireUnpaidStripeOrders, replaceOlderUnpaidCheckouts, type UnpaidDeps } from "../unpaid-checkouts.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h?.close(); });

const n = async (q: string) => (await h.d1.prepare(q).first<{ n: number }>())!.n;
const deps = (intent: "cancelled" | "in_flight" | "none" = "none") => ({
  cancelOrder: vi.fn(async (db: typeof h.db, id: string) => { await db.run((await import("drizzle-orm")).sql`UPDATE orders SET status = 'cancelled' WHERE id = ${id}`); }),
  cancelOpenIntent: vi.fn(async () => intent),
}) satisfies UnpaidDeps;

async function unpaid(userOf?: { user: { id: string } }, over: Partial<typeof schema.payments.$inferInsert> = {}) {
  const s = await seedOrder(h.db, "pending");
  if (userOf) await h.d1.exec(`update orders set user_id = '${userOf.user.id}' where id = '${s.order.id}'`);
  const [pay] = await h.db.insert(schema.payments).values({ orderId: s.order.id, organizationId: s.org.id, method: "stripe", status: "awaiting_payment", amount: "10.00", expiresAt: Date.now() - 1000, ...over } as never).returning();
  return { ...s, pay: pay! };
}

describe("unpaid checkouts", () => {
  it("expires only lapsed unpaid card orders, once, and notes them once", async () => {
    const lapsed = await unpaid();
    const live = await unpaid(undefined, { expiresAt: Date.now() + 600_000 });
    const d = deps();
    expect(await expireUnpaidStripeOrders(h.db, d, {})).toBeGreaterThanOrEqual(1);
    expect(await expireUnpaidStripeOrders(h.db, d, {})).toBe(0);
    expect(await n(`select count(*) n from orders where id = '${lapsed.order.id}' and status = 'cancelled'`)).toBe(1);
    expect(await n(`select count(*) n from orders where id = '${live.order.id}' and status = 'pending'`)).toBe(1);
    expect(await n(`select count(*) n from order_activities where order_id = '${lapsed.order.id}' and note = 'Unpaid card payment expired'`)).toBe(1);
  });

  it("a charge in progress (lease held) or an intent in flight is left alone", async () => {
    const busy = await unpaid();
    await acquireLease(`stripe-charge:${busy.pay.id}`, "payer", 60_000);
    const flying = await unpaid(undefined, { providerRef: "pi_flying" });
    const d = deps("in_flight");
    await expireUnpaidStripeOrders(h.db, d, { orderId: busy.order.id });
    await expireUnpaidStripeOrders(h.db, d, { orderId: flying.order.id });
    expect(await n(`select count(*) n from orders where id in ('${busy.order.id}','${flying.order.id}') and status = 'pending'`)).toBe(2);
  });

  it("a new checkout replaces only the customer's OLDER unpaid ones, by creation time not id", async () => {
    const first = await unpaid();
    await new Promise((r) => setTimeout(r, 5));
    const second = await unpaid(first);
    await new Promise((r) => setTimeout(r, 5));
    const third = await unpaid(first);
    expect(await replaceOlderUnpaidCheckouts(h.db, deps(), first.user.id, second.order.id)).toBe(1);
    expect(await n(`select count(*) n from orders where id = '${first.order.id}' and status = 'cancelled'`)).toBe(1);
    expect(await n(`select count(*) n from orders where id in ('${second.order.id}','${third.order.id}') and status = 'pending'`)).toBe(2);
  });

  it("cancelUnpaidCheckouts takes every unpaid card order of the customer", async () => {
    const a = await unpaid();
    const b = await unpaid(a);
    expect(await cancelUnpaidCheckouts(h.db, deps(), a.user.id)).toBe(2);
    expect(await n(`select count(*) n from orders where id in ('${a.order.id}','${b.order.id}') and status = 'cancelled'`)).toBe(2);
  });

  it("staff cancel voids an open add-on link, and notes a card that may be mid-payment once", async () => {
    const addon = await unpaid(undefined, { addonRequest: { selections: [], openTiffins: 1, amountDue: 1, taxes: [] }, expiresAt: Date.now() + 1000 } as never);
    await cancelOrderAndOpenPayments(h.db, deps(), addon.order.id, null);
    expect(await n(`select count(*) n from payments where id = '${addon.pay.id}' and status = 'rejected' and expires_at = 0`)).toBe(1);
    const flying = await unpaid(undefined, { providerRef: "pi_f2" });
    await cancelOrderAndOpenPayments(h.db, deps("in_flight"), flying.order.id, null);
    await cancelOrderAndOpenPayments(h.db, deps("in_flight"), flying.order.id, null).catch(() => {});
    expect(await n(`select count(*) n from order_activities where order_id = '${flying.order.id}' and note like 'A card payment on this order may still%'`)).toBe(1);
  });
});
