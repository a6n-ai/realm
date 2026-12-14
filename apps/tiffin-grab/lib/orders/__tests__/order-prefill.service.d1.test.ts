import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { findRenewableOrder, readOrderPrefill } from "../order-prefill.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("order-prefill.service.d1", () => {
  it("findRenewableOrder picks the newest non-cancelled order inside visible orgs and fails closed", async () => {
    const m1 = await seedOrder(h.db, "completed");
    await h.db.update(s.orders).set({ startDate: "2026-11-01", createdAt: 100 }).where(eq(s.orders.id, m1.order.id));
    const [newer] = await h.db.insert(s.orders).values({
      userId: m1.user.id, organizationId: m1.org.id, planId: m1.order.planId, mealSizeId: m1.order.mealSizeId, frequencyId: m1.order.frequencyId,
      status: "active", durationWeeks: 4, startDate: "2026-12-01", tiffinCount: 20, perTiffinPrice: "10.00", pricingSnapshot: {}, total: "200.00",
      deploymentId: `R-${m1.order.id}`, fullName: "Test", addressLine: "1 Main", city: "Calgary", postalCode: "T2T2T2", createdAt: 200,
    } as never).returning();
    await h.db.insert(s.orders).values({
      userId: m1.user.id, organizationId: m1.org.id, planId: m1.order.planId, mealSizeId: m1.order.mealSizeId, frequencyId: m1.order.frequencyId,
      status: "cancelled", durationWeeks: 4, startDate: "2027-01-01", tiffinCount: 20, perTiffinPrice: "10.00", pricingSnapshot: {}, total: "200.00",
      deploymentId: `C-${m1.order.id}`, fullName: "Test", addressLine: "1 Main", city: "Calgary", postalCode: "T2T2T2", createdAt: 300,
    } as never);

    expect(await findRenewableOrder(h.db, m1.user.id, [m1.org.id])).toEqual({ publicId: newer!.id, deploymentId: newer!.deploymentId });
    expect(await findRenewableOrder(h.db, m1.user.id, ["org_other"])).toBeNull();
    expect(await findRenewableOrder(h.db, m1.user.id, [])).toBeNull();
  });

  it("readOrderPrefill loads plan/size/frequency/addons, hides archived addresses, omits addons for trials, and scopes by org", async () => {
    const m = await seedOrder(h.db, "active");
    const [adr] = await h.db.insert(s.customerAddresses).values({
      userId: m.user.id, organizationId: m.org.id, label: "Home", fullName: "Test", addressLine: "1 Main", city: "Calgary", province: "AB", postalCode: "T2T2T2", isDefault: true,
    } as never).returning();
    await h.db.update(s.orders).set({ addressId: adr!.id }).where(eq(s.orders.id, m.order.id));
    await h.db.insert(s.orderAddons).values([
      { orderId: m.order.id, addonKey: "z_roti", addonName: "Roti", category: "side", planId: m.order.planId, tuAmount: "1.00", pricePerTiffin: "2.00", qty: 2, amount: "40.00" },
      { orderId: m.order.id, addonKey: "a_raita", addonName: "Raita", category: "side", planId: m.order.planId, tuAmount: "1.00", pricePerTiffin: "1.50", qty: 1, amount: "15.00" },
    ] as never);

    const prefill = await readOrderPrefill(h.db, m.order.id, [m.org.id]);
    expect(prefill).toMatchObject({
      orderId: m.order.id,
      userPublicId: m.user.id,
      mealSizeId: m.order.mealSizeId,
      addressPublicId: adr!.id,
      addons: [{ key: "a_raita", qty: 1 }, { key: "z_roti", qty: 2 }],
    });

    // Archived address falls back to null addressPublicId.
    await h.db.update(s.customerAddresses).set({ archivedAt: Date.now() }).where(eq(s.customerAddresses.id, adr!.id));
    expect((await readOrderPrefill(h.db, m.order.id, [m.org.id]))?.addressPublicId).toBeNull();

    // Trial carries no addons.
    await h.db.update(s.orders).set({ trialLength: 3 }).where(eq(s.orders.id, m.order.id));
    expect((await readOrderPrefill(h.db, m.order.id, [m.org.id]))?.addons).toEqual([]);

    // Visibility scoping fails closed.
    expect(await readOrderPrefill(h.db, m.order.id, ["org_other"])).toBeNull();
    expect(await readOrderPrefill(h.db, m.order.id, [])).toBeNull();
  });
});
