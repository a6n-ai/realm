import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { buildAnalyticsScope } from "../metrics/scope.d1";
import { getEmployeeRollup } from "../employees.service.d1";

const TZ = "America/Toronto";
let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("employees.service.d1", () => {
  it("merges lead, ticket, coupon, order, renewal, revenue (with tax/refund/cancelled-paid), and action metrics per staff rep and isolates orgs", async () => {
    const mar10 = Date.parse("2026-03-10T16:00:00Z");

    const [rep] = await h.db.insert(s.users).values({
      email: "rep-emp@example.com",
      name: "Asha",
      role: "admin",
      isSystem: false,
      bauthCreatedAt: new Date(),
      bauthUpdatedAt: new Date(),
    } as never).returning();

    const [src] = await h.db.insert(s.leadSources).values({ key: "emp_src", label: "Web" } as never).returning();

    // Order 1 owned by rep: $100 subtotal + $13 tax = $113.00 paid; $22.60 refund (ex tax $20) -> net $80.00
    const a1 = await seedOrder(h.db, "active");
    const orgId = a1.org.id;
    await h.db.update(s.orders).set({
      currentOwner: rep!.id,
      total: "113.00",
      tiffinCount: 10,
      pricingSnapshot: { subtotal: 100, taxTotal: 13, total: 113, tiffinCount: 10 },
      createdAt: mar10,
    }).where(eq(s.orders.id, a1.order.id));
    const [pay1] = await h.db.insert(s.payments).values({
      orderId: a1.order.id,
      organizationId: orgId,
      amount: "113.00",
      status: "paid",
      method: "stripe",
      capturedAt: mar10,
      createdAt: mar10,
    } as never).returning();
    await h.db.insert(s.ledgerEntries).values({
      userId: a1.user.id,
      orderId: a1.order.id,
      paymentId: pay1!.id,
      organizationId: orgId,
      direction: "debit",
      type: "refund",
      amount: "22.60",
      createdAt: mar10,
    } as never);
    await h.db.insert(s.orderActivities).values([
      { orderId: a1.order.id, organizationId: orgId, type: "created", createdBy: rep!.id, createdAt: mar10 },
      { orderId: a1.order.id, organizationId: orgId, type: "activated", createdBy: rep!.id, createdAt: mar10 + 1 },
      // Customer action must not make the customer appear as a rep
      { orderId: a1.order.id, organizationId: orgId, type: "paused", createdBy: a1.user.id, createdAt: mar10 + 2 },
    ] as never);

    // Order 2: cancelled-but-paid, unassigned owner ($20 net -> unassignedRevenue)
    const a2 = await seedOrder(h.db, "cancelled");
    await h.db.update(s.orders).set({
      organizationId: orgId,
      currentOwner: null,
      total: "20.00",
      pricingSnapshot: { subtotal: 20, taxTotal: 0, total: 20 },
      createdAt: mar10,
    }).where(eq(s.orders.id, a2.order.id));
    await h.db.insert(s.payments).values({
      orderId: a2.order.id,
      organizationId: orgId,
      amount: "20.00",
      status: "simulated_paid",
      method: "cash",
      capturedAt: mar10,
      createdAt: mar10,
    } as never);

    // Order 3: owned by non-staff customer ($15 net -> joins unassignedRevenue)
    const a3 = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({
      organizationId: orgId,
      currentOwner: a3.user.id,
      total: "15.00",
      pricingSnapshot: { subtotal: 15, taxTotal: 0, total: 15 },
      createdAt: mar10,
    }).where(eq(s.orders.id, a3.order.id));
    await h.db.insert(s.payments).values({
      orderId: a3.order.id,
      organizationId: orgId,
      amount: "15.00",
      status: "paid",
      method: "stripe",
      capturedAt: mar10,
      createdAt: mar10,
    } as never);

    // Inquiries owned by rep: 1 converted + 1 contacted, plus renewal_started + renewed
    const [inq1] = await h.db.insert(s.inquiries).values({
      fullName: "Emp Lead 1",
      phone: "+16475551001",
      sourceId: src!.id,
      stage: "converted",
      currentOwner: rep!.id,
      organizationId: orgId,
      createdAt: mar10,
    } as never).returning();
    await h.db.insert(s.inquiries).values({
      fullName: "Emp Lead 2",
      phone: "+16475551002",
      sourceId: src!.id,
      stage: "contacted",
      currentOwner: rep!.id,
      organizationId: orgId,
      createdAt: mar10,
    } as never);
    await h.db.insert(s.inquiryActivities).values([
      { inquiryId: inq1!.id, organizationId: orgId, type: "renewal_started", orderId: a1.order.id, createdAt: mar10 },
      { inquiryId: inq1!.id, organizationId: orgId, type: "renewed", orderId: a1.order.id, createdAt: mar10 + 1 },
    ] as never);

    // Ticket resolved by rep in 1 hour
    await h.db.insert(s.tickets).values({
      raisedBy: a1.user.id,
      orderId: a1.order.id,
      organizationId: orgId,
      currentOwner: rep!.id,
      subject: "Resolved ticket",
      category: "delivery",
      status: "resolved",
      createdAt: mar10,
      closedAt: mar10 + 3_600_000,
    } as never);

    // Rep daily coupon
    await h.db.insert(s.coupons).values({
      code: "EMP-DAILY-1",
      kind: "rep_daily",
      name: "Daily",
      valueAmount: "5.00",
      ownerUserId: rep!.id,
      istDate: "2026-03-10",
      organizationId: orgId,
      createdAt: mar10,
    } as never);

    // Other org activity owned by rep (must NOT appear when scoped to orgId)
    const other = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({
      currentOwner: rep!.id,
      total: "500.00",
      pricingSnapshot: { subtotal: 500, taxTotal: 0, total: 500 },
      createdAt: mar10,
    }).where(eq(s.orders.id, other.order.id));
    await h.db.insert(s.payments).values({
      orderId: other.order.id,
      organizationId: other.org.id,
      amount: "500.00",
      status: "paid",
      method: "stripe",
      capturedAt: mar10,
      createdAt: mar10,
    } as never);
    await h.db.insert(s.orderActivities).values({
      orderId: other.order.id,
      organizationId: other.org.id,
      type: "created",
      createdBy: rep!.id,
      createdAt: mar10,
    } as never);

    const scope = buildAnalyticsScope({ from: "2026-03-01", to: "2026-03-31" }, [orgId], TZ);
    const rollup = await getEmployeeRollup(h.db, scope);
    expect(rollup.unassignedRevenue).toBe(35);
    expect(rollup.rows).toEqual([
      {
        userId: rep!.id,
        publicId: rep!.id,
        name: "Asha",
        leadsWorked: 2,
        leadsConverted: 1,
        conversionRatePct: 50,
        ticketsResolved: 1,
        avgResolutionHours: 1,
        repDailyCoupons: 1,
        ordersOwned: 1,
        revenueOwned: 80,
        renewalRatePct: 100,
        actions: 2,
      },
    ]);

    const empty = buildAnalyticsScope({ from: "2026-03-01", to: "2026-03-31" }, [], TZ);
    expect(await getEmployeeRollup(h.db, empty)).toEqual({ rows: [], unassignedRevenue: 0 });
  });
});
