import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { parsePaymentConfig } from "@foundry/payments";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { setPaymentConfig } from "@/lib/payments/payment-config.d1";
import { orderDetailData, type OrderDetailPerms } from "../order-detail.page-data.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

const OPTS = { proofView: async () => null, payOrigin: "https://app.test" };
const NOW = Date.UTC(2026, 11, 22, 16, 0, 0); // 2026-12-22 11:00 EST
const ALL_PERMS: OrderDetailPerms = {
  orderManage: true,
  orderWrite: true,
  financeRead: true,
  financeCharge: true,
  financeRefund: true,
  memberUpdate: true,
};
const NO_PERMS: OrderDetailPerms = {
  orderManage: false,
  orderWrite: false,
  financeRead: false,
  financeCharge: false,
  financeRefund: false,
  memberUpdate: false,
};

let seq = 0;
const tag = () => `${Date.now().toString(36)}_${(seq += 1)}`;

describe("order-detail.page-data.d1", () => {
  it("returns null for missing orders and orders outside visible", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");

    expect(await orderDetailData(h.db, "ord_missing", "all", ALL_PERMS, { now: NOW, ...OPTS })).toBeNull();
    expect(await orderDetailData(h.db, a.order.id, [], ALL_PERMS, { now: NOW, ...OPTS })).toBeNull();
    expect(await orderDetailData(h.db, a.order.id, [b.org.id], ALL_PERMS, { now: NOW, ...OPTS })).toBeNull();
  });

  it("loads visible order details, scopes sibling orders & renewals to visible, and enforces perms", async () => {
    await setPaymentConfig(h.db, parsePaymentConfig({
      methods: [
        { id: "etransfer", kind: "manual", label: "e-Transfer", enabled: true, payeeHandle: "pay@tiffin.test", taxes: [] },
        { id: "stripe", kind: "online", label: "Card", enabled: true, taxes: [] },
      ],
    }));

    const a = await seedOrder(h.db, "active");
    const other = await seedOrder(h.db, "active");
    await h.db.update(s.organization).set({ isDefaultLocation: true }).where(eq(s.organization.id, a.org.id));

    const [zone] = await h.db.insert(s.deliveryZones).values({ name: "Downtown", postalPrefixes: ["T2T"], active: true, organizationId: a.org.id } as never).returning();
    const [staff] = await h.db.insert(s.users).values({
      name: "Owner One",
      email: `owner_${tag()}@example.com`,
      role: "admin",
      status: "active",
      bauthCreatedAt: new Date(),
      bauthUpdatedAt: new Date(),
    } as never).returning();
    await h.db.insert(s.member).values({ organizationId: a.org.id, userId: staff!.id, role: "admin" } as never);
    await h.db.update(s.users).set({ stripeCustomerId: "cus_123" }).where(eq(s.users.id, a.user.id));

    await h.db.update(s.orders).set({
      zoneId: zone!.id,
      currentOwner: staff!.id,
      lookOutAt: NOW - 1000,
      lookOutBy: staff!.id,
      lookOutNote: "Check spice",
      pricingSnapshot: { paymentMethodId: "etransfer", subtotal: 200, total: 200, lineItems: [], adjustments: [], taxLines: [], taxTotal: 0, tiffinCount: 20, perTiffinPrice: 10 },
    } as never).where(eq(s.orders.id, a.order.id));

    // Deliveries on the main order
    await h.db.insert(s.deliveries).values([
      { orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2026-12-21", status: "scheduled", cutoffAt: Date.UTC(2026, 11, 20, 23), tiffinUnits: 1, optimoCompletionStatus: "success" },
      { orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2026-12-23", status: "scheduled", cutoffAt: Date.UTC(2026, 11, 22, 23), tiffinUnits: 1, routeDriverName: "Raj" },
    ] as never);

    // Payments: one paid, one pending_verification, one active addon awaiting_payment
    await h.db.insert(s.payments).values([
      { orderId: a.order.id, organizationId: a.org.id, method: "etransfer", status: "paid", amount: "100.00", createdAt: NOW - 5000 },
      { orderId: a.order.id, organizationId: a.org.id, method: "etransfer", status: "pending_verification", amount: "100.00", reference: "ET-1", createdAt: NOW - 3000 },
      {
        orderId: a.order.id,
        organizationId: a.org.id,
        method: "stripe",
        status: "awaiting_payment",
        amount: "20.00",
        expiresAt: NOW + 86_400_000,
        addonRequest: { selections: [], taxes: [], openTiffins: 2, lines: [{ label: "Extra Roti", amount: 20 }], addonSubtotal: 20, taxTotal: 0, amountDue: 20, quotedAt: NOW - 1000 },
        createdAt: NOW - 1000,
      },
    ] as never);

    // Activities: one note, one payment activity
    await h.db.insert(s.orderActivities).values([
      { orderId: a.order.id, organizationId: a.org.id, type: "note", note: "Customer called", createdBy: staff!.id, createdAt: NOW - 2000 },
      { orderId: a.order.id, organizationId: a.org.id, type: "payment_claimed", note: "etransfer · ref ET-1", createdBy: a.user.id, createdAt: NOW - 1500 },
    ] as never);

    // Sibling running plans & unpaid renewals: one visible (org a), one hidden (org other)
    const [visibleSibling] = await h.db.insert(s.orders).values({
      userId: a.user.id, organizationId: a.org.id, planId: a.order.planId, mealSizeId: a.order.mealSizeId, frequencyId: a.order.frequencyId,
      status: "active", durationWeeks: 4, startDate: "2027-01-25", tiffinCount: 20, perTiffinPrice: "10.00", pricingSnapshot: {}, total: "200.00",
      deploymentId: `SIB-V-${tag()}`, fullName: "Test", addressLine: "1 Main", city: "Calgary", postalCode: "T2T2T2",
    } as never).returning();
    await h.db.insert(s.orders).values({
      userId: a.user.id, organizationId: other.org.id, planId: a.order.planId, mealSizeId: a.order.mealSizeId, frequencyId: a.order.frequencyId,
      status: "active", durationWeeks: 4, startDate: "2027-02-25", tiffinCount: 20, perTiffinPrice: "10.00", pricingSnapshot: {}, total: "200.00",
      deploymentId: `SIB-H-${tag()}`, fullName: "Test", addressLine: "1 Main", city: "Calgary", postalCode: "T2T2T2",
    } as never);
    const [visibleRenewal] = await h.db.insert(s.orders).values({
      userId: a.user.id, organizationId: a.org.id, planId: a.order.planId, mealSizeId: a.order.mealSizeId, frequencyId: a.order.frequencyId,
      status: "pending", durationWeeks: 4, startDate: "2027-03-01", tiffinCount: 20, perTiffinPrice: "10.00", pricingSnapshot: {}, total: "200.00",
      deploymentId: `REN-V-${tag()}`, fullName: "Test", addressLine: "1 Main", city: "Calgary", postalCode: "T2T2T2",
    } as never).returning();

    const full = await orderDetailData(h.db, a.order.id, [a.org.id], ALL_PERMS, { now: NOW, proofView: async () => null, payOrigin: "https://app.test/" });
    expect(full).not.toBeNull();
    expect(full!.orderId).toBe(a.order.id);
    expect(full!.page.owner).toEqual({ publicId: staff!.id, name: "Owner One" });
    expect(full!.page.reassignStaff?.map((x) => x.publicId)).toContain(staff!.id);
    expect(full!.page.lookOut).toMatchObject({ note: "Check spice", byName: "Owner One" });
    expect(full!.page.overview.zoneName).toBe("Downtown");
    expect(full!.page.overview.order.pricing?.subtotal).toBe(200);
    expect(full!.page.otherPlans.map((p) => p.publicId)).toEqual([visibleSibling!.id]);
    expect(full!.page.unpaidRenewal).toEqual({ publicId: visibleRenewal!.id, deploymentId: visibleRenewal!.deploymentId });
    expect(full!.page.stages.renewal).toEqual({ deploymentId: visibleSibling!.deploymentId, startDate: "2027-01-25" });
    expect(full!.page.stages.money).toEqual({ paid: 100, total: 200, due: 100, refunded: 0, toReview: 1 });
    expect(full!.page.pendingPay).toEqual({ amount: "100.00", method: "etransfer", reference: "ET-1", hasProof: false });
    expect(full!.page.payments).toMatchObject({
      orderId: a.order.id,
      checkoutMethodLabel: "e-Transfer",
      canCheck: true,
      canRefund: true,
      canCharge: true,
    });
    expect(Object.values(full!.page.payments!.payLinks)[0]).toMatch(/^https:\/\/app\.test\/me\/pay\//);
    expect(Object.values(full!.page.payments!.payMessages)[0]).toContain("Extra Roti");
    expect(full!.page.activities).toHaveLength(2);
    expect(full!.page.activities.every((act) => act.createdBy === true)).toBe(true);
    expect(full!.page.deliveries.data.paymentReview).toBe(true);
    expect(full!.page.deliveries.data.readOnly).toBe(true);
    expect(full!.page.deliveries.routing).toEqual([]);
    expect(full!.page.deliveries.data.week).not.toBeNull();

    // Without permissions: finance, manage, write, memberUpdate are all stripped
    const restricted = await orderDetailData(h.db, a.order.id, [a.org.id], NO_PERMS, { now: NOW, ...OPTS });
    expect(restricted).not.toBeNull();
    expect(restricted!.page.payments).toBeNull();
    expect(restricted!.page.pendingPay).toBeNull();
    expect(restricted!.page.toReview).toBe(0);
    expect(restricted!.page.unpaidRenewal).toBeNull();
    expect(restricted!.page.stages.money).toBeNull();
    expect(restricted!.page.reassignStaff).toBeNull();
    expect(restricted!.page.complimentary).toBeNull();
    expect(restricted!.page.deliveries.data.canEditDeliveryStatus).toBe(false);
    expect(restricted!.page.deliveries.data.canEditMeals).toBe(false);
    expect(restricted!.page.activities.map((act) => act.type)).toEqual(["note"]);
  });

  it("handles completed orders with unconfirmed past deliveries and complimentary missed options", async () => {
    const c = await seedOrder(h.db, "completed");
    await h.db.insert(s.deliveries).values([
      { orderId: c.order.id, organizationId: c.org.id, deliveryDate: "2026-12-19", status: "scheduled", cutoffAt: Date.UTC(2026, 11, 18, 23), tiffinUnits: 2, optimoCompletionStatus: null },
      { orderId: c.order.id, organizationId: c.org.id, deliveryDate: "2026-12-20", status: "skipped", cutoffAt: Date.UTC(2026, 11, 19, 23), tiffinUnits: 1, optimoCompletionStatus: "failed" },
    ] as never);

    const res = await orderDetailData(h.db, c.order.id, [c.org.id], ALL_PERMS, { now: NOW, free: "dlv_pick", ...OPTS });
    expect(res).not.toBeNull();
    expect(res!.page.deliveries.data.readOnly).toBe(true);
    expect(res!.page.stages.unconfirmed).toEqual({ units: 2, dates: ["2026-12-19"] });
    expect(res!.page.complimentary).toMatchObject({
      orderId: c.order.id,
      ended: true,
      initialForId: "dlv_pick",
    });
    expect(res!.page.complimentary!.missed).toHaveLength(2);
    expect(res!.page.complimentary!.missed[0]!.label).toContain("not delivered");
    expect(res!.page.complimentary!.missed[1]!.label).toContain("not confirmed");
  });
});
