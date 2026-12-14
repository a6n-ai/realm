import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder, datesFor } from "@/db/d1/spike/seed";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { cancelOrderD1 } from "../cancel-order.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

const withDeliveries = async (status: "pending" | "active" = "active") => {
  const seeded = await seedOrder(h.db, status);
  await h.db.insert(s.deliveries).values(datesFor(seeded.order, 3) as never);
  return seeded;
};

describe("cancelOrderD1", () => {
  it("cancels the order and its open deliveries, logs it, and queues one notice", async () => {
    const { order } = await withDeliveries();
    await h.db.update(s.deliveries).set({ status: "skipped" } as never).where(eq(s.deliveries.deliveryDate, "2026-12-21"));
    await cancelOrderD1(h.db, order.id);
    expect((await h.db.select().from(s.orders).where(eq(s.orders.id, order.id)))[0]!.status).toBe("cancelled");
    const rows = await h.db.select({ d: s.deliveries.deliveryDate, st: s.deliveries.status }).from(s.deliveries).where(eq(s.deliveries.orderId, order.id));
    expect(rows.sort((a, b) => a.d.localeCompare(b.d)).map((r) => r.st)).toEqual(["skipped", "cancelled", "cancelled"]);
    expect((await h.db.select().from(s.orderActivities).where(eq(s.orderActivities.orderId, order.id))).map((a) => a.type)).toContain("cancelled");
    expect(await h.db.select().from(s.relayOutbox).where(eq(s.relayOutbox.idempotencyKey, `order_cancelled:${order.id}:email`))).toHaveLength(1);
  });

  it("an order that ends between the read and the commit takes no reversal and no notice from this cancel", async () => {
    const { order, user } = await withDeliveries();
    const streamFor = async () => {
      await h.d1.exec(`update orders set status = 'cancelled' where id = '${order.id}'`);
      return "transactional" as const;
    };
    await expect(cancelOrderD1(h.db, order.id, { streamFor })).rejects.toThrow();
    expect(await h.db.select().from(s.relayOutbox).where(eq(s.relayOutbox.idempotencyKey, `order_cancelled:${order.id}:email`))).toHaveLength(0);
    expect((await h.db.select().from(s.deliveries).where(eq(s.deliveries.orderId, order.id))).every((d) => d.status !== "cancelled")).toBe(true);
    expect(user.id).toBeTruthy();
  });

  it("a second cancel is refused; a completed plan is refused", async () => {
    const { order } = await withDeliveries();
    await cancelOrderD1(h.db, order.id);
    await expect(cancelOrderD1(h.db, order.id)).rejects.toThrow("Order is already cancelled");
    const done = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({ status: "completed" } as never).where(eq(s.orders.id, done.order.id));
    await expect(cancelOrderD1(h.db, done.order.id)).rejects.toThrow("nothing left to cancel");
    await expect(cancelOrderD1(h.db, "nope")).rejects.toThrow("Order not found");
  });

  it("an unpaid order gets its held coins back; the coins the order earned are taken back", async () => {
    const { order, user } = await withDeliveries("pending");
    const now = Date.now();
    await h.db.insert(s.walletLedger).values([
      { userId: user.id, direction: "debit", sourceType: "redemption", sourceId: order.id, coins: 50, orderId: order.id, reservedUntil: now + 100_000 },
      { userId: user.id, direction: "credit", sourceType: "order", sourceId: order.id, eventType: "order_activated", coins: 20, orderId: order.id },
    ] as never);
    await cancelOrderD1(h.db, order.id);
    const rows = await h.db.select().from(s.walletLedger).where(eq(s.walletLedger.userId, user.id));
    expect(rows.find((r) => r.sourceType === "order_reversal")).toMatchObject({ direction: "debit", coins: 20 });
    expect(rows.find((r) => r.sourceType === "redemption")!.reservedUntil).toBeLessThanOrEqual(Date.now());
  });

  it("a paid order keeps its spent coins", async () => {
    const { order, user } = await withDeliveries();
    await h.db.insert(s.payments).values({ orderId: order.id, method: "stripe", status: "paid", amount: "200.00" } as never);
    await h.db.insert(s.walletLedger).values({ userId: user.id, direction: "debit", sourceType: "redemption", sourceId: order.id, coins: 50, orderId: order.id } as never);
    await cancelOrderD1(h.db, order.id);
    const rows = await h.db.select().from(s.walletLedger).where(eq(s.walletLedger.userId, user.id));
    expect(rows.some((r) => r.sourceType === "redemption_reversal")).toBe(false);
  });

  it("clears the look-out flag", async () => {
    const { order } = await withDeliveries();
    await h.db.update(s.orders).set({ lookOutAt: Date.now(), lookOutNote: "watch" } as never).where(eq(s.orders.id, order.id));
    await cancelOrderD1(h.db, order.id);
    expect((await h.db.select().from(s.orders).where(eq(s.orders.id, order.id)))[0]!.lookOutAt).toBeNull();
  });

  it("a paid order's live coin hold is left alone: the paid check sits inside the statement", async () => {
    const { order, user } = await withDeliveries();
    await h.db.insert(s.payments).values({ orderId: order.id, method: "stripe", status: "paid", amount: "200.00" } as never);
    await h.db.insert(s.walletLedger).values({ userId: user.id, direction: "debit", sourceType: "redemption", sourceId: order.id, coins: 40, orderId: order.id, reservedUntil: Date.now() + 100_000 } as never);
    await cancelOrderD1(h.db, order.id);
    const [hold] = await h.db.select().from(s.walletLedger).where(eq(s.walletLedger.userId, user.id));
    expect(hold!.reservedUntil).toBeGreaterThan(Date.now());
  });

  it("referral rewards for the order are taken back and the referral is marked reversed", async () => {
    const { order, user } = await withDeliveries();
    const friend = (await h.db.insert(s.users).values({ email: `f${order.id}@example.com`, bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never).returning())[0]!;
    const [ref] = await h.db.insert(s.referrals).values({ referrerUserId: friend.id, referredUserId: user.id, status: "rewarded", qualifyingOrderId: order.id } as never).returning();
    await h.db.insert(s.walletLedger).values([
      { userId: user.id, direction: "credit", sourceType: "referral", sourceId: ref!.id, eventType: "referral_friend", coins: 30 },
      { userId: friend.id, direction: "credit", sourceType: "referral", sourceId: ref!.id, eventType: "referral_referrer", coins: 50 },
    ] as never);
    await cancelOrderD1(h.db, order.id);
    const back = await h.db.select().from(s.walletLedger).where(eq(s.walletLedger.sourceType, "referral_reversal"));
    expect(back.filter((r) => r.sourceId === ref!.id).map((r) => [r.userId, r.direction, r.coins]).sort()).toEqual([[user.id, "debit", 30], [friend.id, "debit", 50]].sort());
    expect((await h.db.select().from(s.referrals).where(eq(s.referrals.id, ref!.id)))[0]!.status).toBe("reversed");
  });
});
