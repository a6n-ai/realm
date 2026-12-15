import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { findUnpaidRenewal, findUnpaidRenewalForOwner } from "../quick-renew.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

let seq = 0;
const tag = () => `${Date.now().toString(36)}_${(seq += 1)}`;

describe("quick-renew.service.d1", () => {
  it("findUnpaidRenewal filters by user, org, food category, later startDate, unstarted status, and visible scope", async () => {
    const src = await seedOrder(h.db, "active");
    const otherOrg = await seedOrder(h.db, "pending");

    expect(await findUnpaidRenewal(h.db, { userId: null, organizationId: src.org.id })).toBeNull();
    expect(await findUnpaidRenewal(h.db, src.order)).toBeNull();

    const [healthyPlan] = await h.db.insert(s.plans).values({ key: `hl_${tag()}`, name: "Healthy", foodCategory: "healthy", planType: "healthy" } as never).returning();
    const [healthySize] = await h.db.insert(s.mealSizes).values({ key: `hls_${tag()}`, name: "HSize", planId: healthyPlan!.id, tier: "medium", kcalMin: 1, kcalMax: 2, basePrice: "10.00" } as never).returning();

    const insertOrd = async (over: Record<string, unknown>) => {
      const [row] = await h.db.insert(s.orders).values({
        userId: src.user.id,
        organizationId: src.org.id,
        planId: src.order.planId,
        mealSizeId: src.order.mealSizeId,
        frequencyId: src.order.frequencyId,
        status: "pending",
        durationWeeks: 4,
        startDate: "2027-01-18",
        tiffinCount: 20,
        perTiffinPrice: "10.00",
        pricingSnapshot: {},
        total: "200.00",
        deploymentId: `DR-${tag()}`,
        fullName: "Test",
        addressLine: "1 Main",
        city: "Calgary",
        postalCode: "T2T2T2",
        ...over,
      } as never).returning();
      return row!;
    };

    // Different category, different org, same/earlier startDate, and active status must all be ignored.
    await insertOrd({ planId: healthyPlan!.id, mealSizeId: healthySize!.id, startDate: "2027-01-18" });
    await insertOrd({ organizationId: otherOrg.org.id, startDate: "2027-01-18" });
    await insertOrd({ startDate: src.order.startDate });
    await insertOrd({ status: "active", startDate: "2027-01-25" });

    // Valid unpaid renewal
    const renewal = await insertOrd({ status: "pending", startDate: "2027-02-01" });
    await h.db.insert(s.payments).values([
      { orderId: renewal.id, method: "stripe", status: "awaiting_payment", amount: "200.00", createdAt: 100 },
      { orderId: renewal.id, method: "stripe", status: "awaiting_payment", amount: "200.00", createdAt: 200 },
      // Add-on or non-awaiting payments created later must not shadow the plan's stripe pay link
      { orderId: renewal.id, method: "stripe", status: "awaiting_payment", amount: "10.00", createdAt: 300, addonRequest: { selections: [], taxes: [], openTiffins: 1, lines: [], addonSubtotal: 10, taxTotal: 0, amountDue: 10, quotedAt: 300 } },
      { orderId: renewal.id, method: "etransfer", status: "awaiting_payment", amount: "200.00", createdAt: 400 },
    ] as never);
    const [latestStripe] = await h.db.select({ id: s.payments.id }).from(s.payments).where(eq(s.payments.createdAt, 200));

    const found = await findUnpaidRenewal(h.db, src.order, [src.org.id]);
    expect(found).toEqual({
      publicId: renewal.id,
      deploymentId: renewal.deploymentId,
      payPublicId: latestStripe!.id,
    });

    expect(await findUnpaidRenewal(h.db, src.order, [otherOrg.org.id])).toBeNull();
    expect(await findUnpaidRenewal(h.db, src.order, [])).toBeNull();
    expect(await findUnpaidRenewal(h.db, src.order, "all")).toEqual(found);
  });

  it("findUnpaidRenewalForOwner scopes solely by userId across organizations", async () => {
    const a = await seedOrder(h.db, "pending");
    const b = await seedOrder(h.db, "active");

    const hit = await findUnpaidRenewalForOwner(h.db, a.user.id);
    expect(hit).toEqual({ publicId: a.order.id, deploymentId: a.order.deploymentId, payPublicId: null });
    expect(await findUnpaidRenewalForOwner(h.db, b.user.id)).toBeNull();
  });
});
