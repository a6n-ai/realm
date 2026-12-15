import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { parsePaymentConfig } from "@foundry/payments";
import { setPaymentConfig } from "@/lib/payments/payment-config.d1";
import { findUnpaidRenewal, findUnpaidRenewalForOwner, defaultPaymentMethodId, loadPriorSelections, loadQuickRenewForCustomer, pickRenewSource } from "../quick-renew.service.d1";
import type { ClientCatalogSnapshot } from "@/lib/catalog/types";
import { initialSelections } from "@/lib/wizard/selections";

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

  it("loadPriorSelections, loadQuickRenewForCustomer, defaultPaymentMethodId, and pickRenewSource work with D1", async () => {
    const src = await seedOrder(h.db, "active");
    const other = await seedOrder(h.db, "active");
    await h.db.update(s.plans).set({ tagLabel: "Classic", tagColor: "#112233" }).where(eq(s.plans.id, src.order.planId));
    await h.db.update(s.orders).set({ eatingDays: ["mon", "tue", "wed", "thu", "fri"] }).where(eq(s.orders.id, src.order.id));
    await h.db.insert(s.deliveries).values({
      orderId: src.order.id,
      organizationId: src.org.id,
      deliveryDate: "2027-01-15",
      cutoffAt: 1000,
      status: "scheduled",
    } as never);
    const [addr] = await h.db.insert(s.customerAddresses).values({
      userId: src.user.id,
      organizationId: src.org.id,
      label: "Home",
      fullName: "Test",
      addressLine: "1 Main",
      city: "Calgary",
      postalCode: "T2T 2T2",
      isDefault: true,
    } as never).returning();

    const [planRow] = await h.db.select().from(s.plans).where(eq(s.plans.id, src.order.planId));
    const [sizeRow] = await h.db.select().from(s.mealSizes).where(eq(s.mealSizes.id, src.order.mealSizeId));
    const [freqRow] = await h.db.select().from(s.deliveryFrequencies).where(eq(s.deliveryFrequencies.id, src.order.frequencyId));

    const client: ClientCatalogSnapshot = {
      foodCategories: [{ key: "tiffin", name: "Indian", template: "tiffin", ordering: "days", minUnitsPerWeek: null, maxUnitsPerWeek: null, baseDeliveryCharge: null }],
      plans: [{ publicId: planRow!.id, key: planRow!.key, name: planRow!.name, description: null, planType: "tiffin", foodCategory: "tiffin", offeredSlots: ["sabzi"], allowedStartDays: ["mon", "tue", "wed", "thu", "fri"] }],
      mealSizes: [{
        publicId: sizeRow!.id, key: sizeRow!.key, name: sizeRow!.name, description: null, planKey: planRow!.key, tier: "medium",
        components: [], items: [], kcalMin: 1, kcalMax: 2, proteinG: null, carbsG: null, fatG: null, basePrice: 10,
        discountType: "none", discountValue: 0, trial: false, custom: false, priceable: true, servesWeekends: false, allowedDays: null,
      }],
      frequencies: [{ publicId: freqRow!.id, key: freqRow!.key, name: freqRow!.name, daysPerWeek: 5, weekdays: ["mon", "tue", "wed", "thu", "fri"], foodCategory: "tiffin" }],
      durations: [{ publicId: "dur_1", weeks: 4 }],
      zones: [],
      timezone: "America/Toronto",
      cutoffHour: 18,
    };

    const prior = await loadPriorSelections(h.db, src.user.id, client, "tiffin");
    // A days order with no start date is blocked at the wizard's last step, as on Postgres, so the form opens fresh.
    expect(prior).toEqual(initialSelections);
    expect(await loadPriorSelections(h.db, other.user.id, client, "healthy")).toEqual(initialSelections);

    // defaultPaymentMethodId throws without stripeMethodAvailable seam, and resolves with it
    await expect(defaultPaymentMethodId(h.db, null)).rejects.toThrow("not ported");
    await setPaymentConfig(h.db, parsePaymentConfig({
      methods: [{ id: "etransfer", kind: "manual", label: "e-Transfer", enabled: true, payeeHandle: "pay@example.com", taxes: [] }],
    }));
    expect(await defaultPaymentMethodId(h.db, "etransfer", { stripeMethodAvailable: async () => false })).toBe("etransfer");
    expect(await defaultPaymentMethodId(h.db, "etransfer", { stripeMethodAvailable: async () => true })).toBe("stripe");

    const loaded = await loadQuickRenewForCustomer(h.db, src.user.id, src.org.id, "tiffin", {
      loadBuilderInputs: async () => ({ client, today: new Date("2027-01-10T00:00:00Z"), holidayDates: [] }),
      stripeMethodAvailable: async () => false,
    });
    expect(loaded).not.toBeNull();
    expect(loaded!.sourceOrderPublicId).toBe(src.order.id);
    expect(loaded!.lastTiffin).toBe("2027-01-15");
    expect(loaded!.defaultAddressPublicId).toBe(addr!.id);
    expect(loaded!.defaultPaymentMethodId).toBe("etransfer");
    expect(loaded!.tagLabel).toBe("Classic");
    expect(loaded!.tagColor).toBe("#112233");

    expect(await loadQuickRenewForCustomer(h.db, src.user.id, src.org.id, "healthy")).toBeNull();
    expect(pickRenewSource([{ status: "active", trialLength: null, endDate: "2027-01-10", planType: "tiffin" }], "tiffin")).not.toBeNull();
  });
});
