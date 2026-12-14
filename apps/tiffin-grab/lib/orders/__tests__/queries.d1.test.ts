import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and as condAnd, eq as condEq, inList, or as condOr } from "@foundry/commons/model/condition";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { UNASSIGNED_OWNER } from "@/lib/list/presets";
import {
  countFreeTiffinOrders,
  countPaymentReviewOrders,
  lastTiffinSql,
  laterBookedAtFor,
  laterBookedAtLatestFor,
  laterOrderAnyCategorySql,
  laterOrderBookedAtSql,
  laterOrderSql,
  laterPaidOrderBookedAtSql,
  laterPaidOrderSql,
  ordersListWhere,
  renewalStatusSql,
} from "../queries.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("queries.d1 renewal & lastTiffin fragments", () => {
  it("computes lastTiffin, laterOrder across categories/trials, bookedAt timestamps, and renewalStatus", async () => {
    const first = await seedOrder(h.db, "completed");
    const [otherPlan] = await h.db.insert(s.plans).values({ key: `jain_${first.order.id}`, name: "Jain", foodCategory: "jain" } as never).returning();
    const [otherSize] = await h.db.insert(s.mealSizes).values({ key: `js_${first.order.id}`, name: "Jain M", planId: otherPlan!.id, tier: "medium", kcalMin: 1, kcalMax: 2, basePrice: "10.00" } as never).returning();

    // Deliveries for first order: max non-cancelled is 2026-12-25.
    await h.db.insert(s.deliveries).values([
      { orderId: first.order.id, organizationId: first.org.id, deliveryDate: "2026-12-21", status: "scheduled", cutoffAt: 1000 },
      { orderId: first.order.id, organizationId: first.org.id, deliveryDate: "2026-12-25", status: "scheduled", cutoffAt: 1000 },
      { orderId: first.order.id, organizationId: first.org.id, deliveryDate: "2026-12-30", status: "cancelled", cutoffAt: 1000 },
    ] as never);

    // Parallel plan in same category that ends BEFORE first's last tiffin -> NOT a renewal.
    const [parallel] = await h.db.insert(s.orders).values({
      userId: first.user.id, organizationId: first.org.id, planId: first.order.planId, mealSizeId: first.order.mealSizeId, frequencyId: first.order.frequencyId,
      status: "active", durationWeeks: 1, startDate: "2026-12-22", tiffinCount: 1, perTiffinPrice: "10.00", pricingSnapshot: {}, total: "10.00",
      deploymentId: `P-${first.order.id}`, fullName: "Test", addressLine: "1 Main", city: "Calgary", postalCode: "T2T2T2", createdAt: 100,
    } as never).returning();
    await h.db.insert(s.deliveries).values({ orderId: parallel!.id, organizationId: first.org.id, deliveryDate: "2026-12-23", status: "scheduled", cutoffAt: 1000 } as never);

    // Different food category starting later -> counts for laterOrderAnyCategorySql only.
    const [jainLater] = await h.db.insert(s.orders).values({
      userId: first.user.id, organizationId: first.org.id, planId: otherPlan!.id, mealSizeId: otherSize!.id, frequencyId: first.order.frequencyId,
      status: "active", durationWeeks: 1, startDate: "2026-12-26", tiffinCount: 5, perTiffinPrice: "10.00", pricingSnapshot: {}, total: "50.00",
      deploymentId: `J-${first.order.id}`, fullName: "Test", addressLine: "1 Main", city: "Calgary", postalCode: "T2T2T2", createdAt: 150,
    } as never).returning();
    void jainLater;

    const [beforeRenewal] = await h.db.select({
      lastTiffin: lastTiffinSql,
      later: laterOrderSql,
      laterAny: laterOrderAnyCategorySql,
      laterPaid: laterPaidOrderSql,
      status: renewalStatusSql(false),
    }).from(s.orders).where(eq(s.orders.id, first.order.id));
    expect(beforeRenewal!.lastTiffin).toBe("2026-12-25");
    expect(Boolean(beforeRenewal!.later)).toBe(false);
    expect(Boolean(beforeRenewal!.laterAny)).toBe(true);
    expect(Boolean(beforeRenewal!.laterPaid)).toBe(false);
    expect(beforeRenewal!.status).toBe("none");

    // Later waitlisted trial in same category (booked at 200) -> laterOrderSql true, laterPaidOrderSql false.
    await h.db.insert(s.orders).values({
      userId: first.user.id, organizationId: first.org.id, planId: first.order.planId, mealSizeId: first.order.mealSizeId, frequencyId: first.order.frequencyId,
      status: "waitlisted", trialLength: 3, durationWeeks: 1, startDate: "2026-12-26", tiffinCount: 3, perTiffinPrice: "10.00", pricingSnapshot: {}, total: "30.00",
      deploymentId: `W-${first.order.id}`, fullName: "Test", addressLine: "1 Main", city: "Calgary", postalCode: "T2T2T2", createdAt: 200,
    } as never);
    // Later pending non-trial in same category (booked at 300)
    await h.db.insert(s.orders).values({
      userId: first.user.id, organizationId: first.org.id, planId: first.order.planId, mealSizeId: first.order.mealSizeId, frequencyId: first.order.frequencyId,
      status: "pending", durationWeeks: 2, startDate: "2026-12-27", tiffinCount: 10, perTiffinPrice: "10.00", pricingSnapshot: {}, total: "100.00",
      deploymentId: `U-${first.order.id}`, fullName: "Test", addressLine: "1 Main", city: "Calgary", postalCode: "T2T2T2", createdAt: 300,
    } as never);

    const [mid] = await h.db.select({
      later: laterOrderSql,
      laterPaid: laterPaidOrderSql,
      bookedAt: laterOrderBookedAtSql,
      paidBookedAt: laterPaidOrderBookedAtSql,
      bookedForAll: laterBookedAtFor(false),
      bookedForPaid: laterBookedAtFor(true),
      latestAll: laterBookedAtLatestFor(false),
      statusAll: renewalStatusSql(false),
      statusPaid: renewalStatusSql(true),
    }).from(s.orders).where(eq(s.orders.id, first.order.id));
    expect(Boolean(mid!.later)).toBe(true);
    expect(Boolean(mid!.laterPaid)).toBe(true);
    expect(mid!.bookedAt).toBe(200);
    expect(mid!.paidBookedAt).toBe(300);
    expect(mid!.bookedForAll).toBe(200);
    expect(mid!.bookedForPaid).toBe(300);
    expect(mid!.latestAll).toBe(300);
    expect(mid!.statusAll).toBe("unpaid");
    expect(mid!.statusPaid).toBe("unpaid");

    // Later active non-trial (booked at 400) -> renewalStatus becomes "renewed".
    await h.db.insert(s.orders).values({
      userId: first.user.id, organizationId: first.org.id, planId: first.order.planId, mealSizeId: first.order.mealSizeId, frequencyId: first.order.frequencyId,
      status: "active", durationWeeks: 2, startDate: "2026-12-28", tiffinCount: 10, perTiffinPrice: "10.00", pricingSnapshot: {}, total: "100.00",
      deploymentId: `A-${first.order.id}`, fullName: "Test", addressLine: "1 Main", city: "Calgary", postalCode: "T2T2T2", createdAt: 400,
    } as never);
    const [after] = await h.db.select({ status: renewalStatusSql(true), latestPaid: laterBookedAtLatestFor(true) }).from(s.orders).where(eq(s.orders.id, first.order.id));
    expect(after!.status).toBe("renewed");
    expect(after!.latestPaid).toBe(400);
  });
});

describe("queries.d1 badge counters and ordersListWhere", () => {
  it("counts payment-review and free-tiffin orders scoped by visible organizations", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "pending");
    const c = await seedOrder(h.db, "cancelled");
    await h.db.update(s.orders).set({ complimentaryTiffins: 2, createdAt: 50_000 }).where(eq(s.orders.id, a.order.id));
    await h.db.update(s.orders).set({ complimentaryTiffins: 2, createdAt: 50_000 }).where(eq(s.orders.id, c.order.id));
    await h.db.insert(s.payments).values([
      { orderId: a.order.id, organizationId: a.org.id, amount: "10.00", status: "pending_verification" },
      // Add-on payment must not trigger paymentReviewWhere.
      { orderId: b.order.id, organizationId: b.org.id, amount: "5.00", status: "awaiting_payment", addonRequest: { selections: [], taxes: [], openTiffins: 0, lines: [], addonSubtotal: 5, taxTotal: 0, amountDue: 5, quotedAt: 1 } },
      { orderId: c.order.id, organizationId: c.org.id, amount: "10.00", status: "awaiting_payment" },
    ] as never);

    expect(await countPaymentReviewOrders(h.db, [a.org.id])).toBe(1);
    expect(await countPaymentReviewOrders(h.db, [b.org.id])).toBe(0);
    expect(await countPaymentReviewOrders(h.db, [])).toBe(0);

    expect(await countFreeTiffinOrders(h.db, [a.org.id], { from: "40000", to: "60000" })).toBe(1);
    expect(await countFreeTiffinOrders(h.db, [a.org.id], { from: "70000" })).toBe(0);
    expect(await countFreeTiffinOrders(h.db, [c.org.id])).toBe(0);
    expect(await countFreeTiffinOrders(h.db, [])).toBe(0);
  });

  it("filters ordersListWhere by owner, planType, catalog facets, email/text search, opts and visible orgs", async () => {
    const [owner] = await h.db.insert(s.users).values({ email: "rep-q@example.com", role: "admin", bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never).returning();
    const [zone] = await h.db.insert(s.deliveryZones).values({ name: "NorthZoneQ", postalPrefixes: ["T9A"], active: true } as never).returning();
    const m1 = await seedOrder(h.db, "active");
    const m2 = await seedOrder(h.db, "cancelled");
    await h.db.update(s.users).set({ email: "Alice.Filter@Example.com" }).where(eq(s.users.id, m1.user.id));
    await h.db.update(s.orders).set({
      currentOwner: owner!.id,
      zoneId: zone!.id,
      fullName: "Alice Filter",
      lookOutAt: 90_000,
      complimentaryTiffins: 1,
    }).where(eq(s.orders.id, m1.order.id));
    await h.db.insert(s.deliveries).values([
      { orderId: m1.order.id, organizationId: m1.org.id, deliveryDate: "2026-12-01", status: "scheduled", cutoffAt: 1000, tiffinUnits: 1, complimentaryNote: "Bonus" },
    ] as never);
    await h.db.insert(s.orderActivities).values({ orderId: m2.order.id, organizationId: m2.org.id, type: "cancelled", createdAt: 123_456 } as never);

    const [plan] = await h.db.select().from(s.plans).where(eq(s.plans.id, m1.order.planId));
    const [size] = await h.db.select().from(s.mealSizes).where(eq(s.mealSizes.id, m1.order.mealSizeId));
    const [freq] = await h.db.select().from(s.deliveryFrequencies).where(eq(s.deliveryFrequencies.id, m1.order.frequencyId));

    const find = (cond: Parameters<typeof ordersListWhere>[1], vis: Parameters<typeof ordersListWhere>[2], opts?: Parameters<typeof ordersListWhere>[3]) =>
      h.db.select({ id: s.orders.id }).from(s.orders).where(ordersListWhere(h.db, cond, vis, opts));

    const rich = condAnd(
      condEq("owner", owner!.id),
      condEq("planType", "paid"),
      inList("frequency", [freq!.key]),
      inList("plan", [plan!.key]),
      condEq("tier", "medium"),
      inList("mealSize", [size!.key]),
      inList("zone", ["NorthZoneQ"]),
      inList("org", [m1.org.id]),
      condOr({ field: "email", operator: "ilike", value: "%alice.filter%" } as never, { field: "fullName", operator: "contains", value: "alice" } as never),
    );
    expect((await find(rich, [m1.org.id])).map((r) => r.id)).toEqual([m1.order.id]);
    expect(await find(rich, [m2.org.id])).toEqual([]);
    expect(await find(rich, [])).toEqual([]);

    expect((await find(condEq("owner", UNASSIGNED_OWNER), [m2.org.id])).map((r) => r.id)).toEqual([m2.order.id]);
    expect((await find(undefined, [m1.org.id], { lookOutOnly: true, freeTiffins: true, freeRange: { from: "2026-12-01", to: "2026-12-02" }, missedAsOf: "2026-12-15" })).map((r) => r.id)).toEqual([m1.order.id]);
    expect((await find(undefined, [m2.org.id], { cancelledInRange: { from: 120_000, to: 130_000 } })).map((r) => r.id)).toEqual([m2.order.id]);
    expect(await find(undefined, [m2.org.id], { cancelledInRange: { from: 1, to: 100 } })).toEqual([]);
  });
});
