import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { DAY_MS } from "@foundry/commons/util/dates";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { getFreeTiffinStats, getLookOutStats, getOrdersOverview, getPaymentReviewStats, OVERDUE_DAYS } from "../orders-stats.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("orders-stats.service.d1", () => {
  it("computes getOrdersOverview KPIs for visible orgs and fails closed on empty scope", async () => {
    // 2026-12-15 12:00:00Z
    const now = Date.UTC(2026, 11, 15, 12);
    const range = { from: Date.UTC(2026, 11, 10), to: Date.UTC(2026, 11, 15, 23, 59, 59, 999) };
    const prevCreated = Date.UTC(2026, 11, 6, 12);
    const curCreated = Date.UTC(2026, 11, 12, 12);

    const prior = await seedOrder(h.db, "completed");
    await h.db.update(s.orders).set({ createdAt: prevCreated, startDate: "2026-12-07" }).where(eq(s.orders.id, prior.order.id));
    await h.db.insert(s.deliveries).values({ orderId: prior.order.id, organizationId: prior.org.id, deliveryDate: "2026-12-12", status: "scheduled", cutoffAt: prevCreated } as never);

    // Same customer + same org + same plan books a returning order starting soon (Dec 17).
    const [ret] = await h.db.insert(s.orders).values({
      userId: prior.user.id, organizationId: prior.org.id, planId: prior.order.planId, mealSizeId: prior.order.mealSizeId, frequencyId: prior.order.frequencyId,
      status: "pending", durationWeeks: 2, startDate: "2026-12-17", tiffinCount: 10, perTiffinPrice: "10.00", pricingSnapshot: {}, total: "100.00",
      deploymentId: `RET-${prior.order.id}`, fullName: "Test", addressLine: "1 Main", city: "Calgary", postalCode: "T2T2T2", createdAt: curCreated,
    } as never).returning();
    void ret;

    const cancelled = await seedOrder(h.db, "cancelled");
    await h.db.update(s.orders).set({ organizationId: prior.org.id, createdAt: prevCreated }).where(eq(s.orders.id, cancelled.order.id));
    await h.db.insert(s.orderActivities).values({ orderId: cancelled.order.id, organizationId: prior.org.id, type: "cancelled", createdAt: curCreated } as never);

    const hidden = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({ createdAt: curCreated, trialLength: 3 }).where(eq(s.orders.id, hidden.order.id));

    const ov = await getOrdersOverview(h.db, range, [prior.org.id], { timezone: "UTC", now });
    expect(ov.newOrders).toEqual({ count: 1, prevCount: 1, returning: 1 });
    expect(ov.startingSoon).toEqual({ count: 1, unpaid: 1, waitlisted: 0 });
    expect(ov.running).toEqual({ count: 0, trials: 0 });
    expect(ov.renewals).toEqual({ ended: 1, renewed: 1 });
    expect(ov.cancelled).toEqual({ count: 1, prevCount: 0 });

    const empty = await getOrdersOverview(h.db, range, [], { timezone: "UTC", now });
    expect(empty).toEqual({
      newOrders: { count: 0, prevCount: 0, returning: 0 },
      startingSoon: { count: 0, unpaid: 0, waitlisted: 0 },
      running: { count: 0, trials: 0 },
      renewals: { ended: 0, renewed: 0 },
      cancelled: { count: 0, prevCount: 0 },
    });
  });

  it("computes getLookOutStats with hidePayments and range scoping", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "pending");
    await h.db.update(s.orders).set({ lookOutAt: 5_000 }).where(eq(s.orders.id, a.order.id));
    await h.db.update(s.orders).set({ organizationId: a.org.id, lookOutAt: 100 }).where(eq(s.orders.id, b.order.id));
    await h.db.insert(s.payments).values({ orderId: b.order.id, organizationId: a.org.id, amount: "20.00", status: "pending_verification" } as never);

    expect(await getLookOutStats(h.db, [a.org.id], { from: 4_000, to: 6_000 })).toEqual({ flagged: 2, running: 1, unpaid: 1, inRange: 1 });
    expect(await getLookOutStats(h.db, [a.org.id], { from: 4_000, to: 6_000 }, { hidePayments: true })).toEqual({ flagged: 2, running: 1, unpaid: 0, inRange: 1 });
    expect(await getLookOutStats(h.db, [], { from: 0, to: 10_000 })).toEqual({ flagged: 0, running: 0, unpaid: 0, inRange: 0 });
  });

  it("computes getPaymentReviewStats converting stored cents to dollars and respects addon exclusion", async () => {
    const now = Date.UTC(2026, 11, 15);
    const a = await seedOrder(h.db, "pending");
    const b = await seedOrder(h.db, "cancelled");
    await h.db.insert(s.payments).values([
      { orderId: a.order.id, organizationId: a.org.id, amount: "40.25", status: "pending_verification", createdAt: now - 1000 },
      { orderId: a.order.id, organizationId: a.org.id, amount: "12.50", status: "awaiting_payment", createdAt: now - (OVERDUE_DAYS + 1) * DAY_MS },
      // Add-on payment and cancelled order payment must be excluded.
      { orderId: a.order.id, organizationId: a.org.id, amount: "99.00", status: "awaiting_payment", createdAt: now - 10 * DAY_MS, addonRequest: { selections: [], taxes: [], openTiffins: 0, lines: [], addonSubtotal: 99, taxTotal: 0, amountDue: 99, quotedAt: 1 } },
      { orderId: b.order.id, organizationId: a.org.id, amount: "50.00", status: "pending_verification", createdAt: now - 1000 },
    ] as never);

    expect(await getPaymentReviewStats(h.db, [a.org.id], now)).toEqual({ owed: 52.75, needsReview: 1, overdue: 1 });
    expect(await getPaymentReviewStats(h.db, [], now)).toEqual({ owed: 0, needsReview: 0, overdue: 0 });
  });

  it("computes getFreeTiffinStats for delivered range and future scheduled rows", async () => {
    const a = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({ complimentaryTiffins: 2 }).where(eq(s.orders.id, a.order.id));
    await h.db.insert(s.deliveries).values([
      { orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2026-12-12", status: "scheduled", cutoffAt: 1000, complimentaryNote: "Free 1" },
      { orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2026-12-20", status: "scheduled", cutoffAt: 1000, complimentaryNote: "Free 2" },
      { orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2026-12-21", status: "paused", cutoffAt: 1000, complimentaryNote: "Paused" },
    ] as never);

    expect(await getFreeTiffinStats(h.db, [a.org.id], { from: "2026-12-01", to: "2026-12-15" }, "2026-12-15")).toEqual({ delivered: 1, toDeliver: 1 });
    expect(await getFreeTiffinStats(h.db, [], { from: "2026-12-01", to: "2026-12-15" }, "2026-12-15")).toEqual({ delivered: 0, toDeliver: 0 });
  });
});
