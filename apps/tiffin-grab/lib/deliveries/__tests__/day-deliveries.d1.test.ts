import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { LABEL_STATUS } from "@/lib/deliveries/label-status";
import { STATUS_DAY_STATUSES, driverNote, listDayDeliveryStatuses, loadDayDeliveries } from "../day-deliveries.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

const DATE = "2030-07-15";
const NOW = Date.UTC(2030, 6, 14, 12);
const FUTURE = Date.UTC(2030, 6, 15, 0);

describe("day-deliveries.d1", () => {
  it("enforces fulfillmentReadyOrder, status filters, org visibility, and resolves drop-off & driverNote", async () => {
    const [apt] = await h.db.insert(s.deliveryStrategyGroups).values({ name: "Condo", active: true } as never).returning();
    const [concierge] = await h.db.insert(s.deliveryStrategies).values({ name: "Concierge", groupId: apt!.id, active: true } as never).returning();

    // 1. Paid active order with inherited drop-off + delivery-level instruction override
    const paid = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({
      fullName: "Alice", deliveryTagId: apt!.id, deliveryStrategyIds: [concierge!.id], deliveryInstructions: "Ring bell",
    }).where(eq(s.orders.id, paid.order.id));
    await h.db.insert(s.payments).values({ orderId: paid.order.id, organizationId: paid.org.id, status: "paid", method: "stripe", amount: "200.00" } as never);
    // Pending add-on payment must NOT block fulfillment.
    await h.db.insert(s.payments).values({
      orderId: paid.order.id, organizationId: paid.org.id, status: "awaiting_payment", method: "stripe", amount: "15.00",
      addonRequest: { selections: [], taxes: [], openTiffins: 1, lines: [], addonSubtotal: 15, taxTotal: 0, amountDue: 15, quotedAt: 1 },
    } as never);
    const [dPaid] = await h.db.insert(s.deliveries).values({
      orderId: paid.order.id, organizationId: paid.org.id, deliveryDate: DATE, cutoffAt: FUTURE, status: "scheduled", tiffinUnits: 2,
    } as never).returning();

    // 2. WordPress imported zero-total completed order (no payment row needed)
    const wp = await seedOrder(h.db, "completed");
    await h.db.update(s.orders).set({ deploymentId: "wc-9001", total: "0.00", fullName: "Bob" }).where(eq(s.orders.id, wp.order.id));
    await h.db.insert(s.deliveries).values({
      orderId: wp.order.id, organizationId: wp.org.id, deliveryDate: DATE, cutoffAt: FUTURE, status: "paused",
      addressLine: "55 Pine", city: "Calgary", postalCode: "T2T2T2", deliveryInstructions: "Side door",
    } as never);

    // 3. Blocked: active order with pending plan payment
    const pendingPay = await seedOrder(h.db, "active");
    await h.db.insert(s.payments).values([
      { orderId: pendingPay.order.id, organizationId: pendingPay.org.id, status: "paid", method: "stripe", amount: "200.00" },
      { orderId: pendingPay.order.id, organizationId: pendingPay.org.id, status: "pending_verification", method: "etransfer", amount: "200.00" },
    ] as never);
    await h.db.insert(s.deliveries).values({ orderId: pendingPay.order.id, organizationId: pendingPay.org.id, deliveryDate: DATE, cutoffAt: FUTURE, status: "scheduled" } as never);

    // 4. Blocked: active order with zero total that is NOT a wc- import and has no payment
    const freeNonWp = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({ total: "0.00" }).where(eq(s.orders.id, freeNonWp.order.id));
    await h.db.insert(s.deliveries).values({ orderId: freeNonWp.order.id, organizationId: freeNonWp.org.id, deliveryDate: DATE, cutoffAt: FUTURE, status: "scheduled" } as never);

    // Default scheduled-only + org scoping
    expect(await loadDayDeliveries(h.db, DATE, undefined, [])).toEqual([]);
    expect(await loadDayDeliveries(h.db, DATE, undefined, ["org_other"])).toEqual([]);

    const scheduledOnly = await loadDayDeliveries(h.db, DATE, undefined, [paid.org.id, wp.org.id, pendingPay.org.id, freeNonWp.org.id]);
    expect(scheduledOnly).toHaveLength(1);
    expect(scheduledOnly[0]!.delivery.id).toBe(dPaid!.id);
    expect(scheduledOnly[0]!.dropOff).toBe("Condo: Concierge");
    expect(scheduledOnly[0]!.driverNote).toBe("Condo: Concierge · Ring bell");

    // STATUS_DAY_STATUSES includes paused wp order too; other org is filtered out when scoped
    const scopedToWp = await loadDayDeliveries(h.db, DATE, STATUS_DAY_STATUSES, [wp.org.id]);
    expect(scopedToWp).toHaveLength(1);
    expect(scopedToWp[0]!.order.id).toBe(wp.order.id);
    expect(scopedToWp[0]!.dropOff).toBeNull();
    expect(scopedToWp[0]!.driverNote).toBe("Side door");
    expect(driverNote("Condo: Concierge", "  ")).toBe("Condo: Concierge");
    expect(driverNote(null, null)).toBeNull();
  });

  it("listDayDeliveryStatuses filters by foodCategory, respects visible scope, and sorts by customerName then orderId", async () => {
    const DATE2 = "2030-07-16";
    const [healthyPlan] = await h.db.insert(s.plans).values({ key: "dd_healthy", name: "Healthy", foodCategory: "healthy", planType: "healthy" } as never).returning();
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({ fullName: "Zara", deploymentId: "ORD-2" }).where(eq(s.orders.id, a.order.id));
    await h.db.update(s.orders).set({ fullName: "Amy", deploymentId: "ORD-1", planId: healthyPlan!.id }).where(eq(s.orders.id, b.order.id));
    await h.db.insert(s.payments).values([
      { orderId: a.order.id, organizationId: a.org.id, status: "simulated_paid", method: "simulated", amount: "100.00" },
      { orderId: b.order.id, organizationId: b.org.id, status: "paid", method: "stripe", amount: "100.00" },
    ] as never);
    await h.db.insert(s.deliveries).values([
      { orderId: a.order.id, organizationId: a.org.id, deliveryDate: DATE2, cutoffAt: FUTURE, status: "scheduled", optimoCompletionStatus: "success" },
      { orderId: b.order.id, organizationId: b.org.id, deliveryDate: DATE2, cutoffAt: FUTURE, status: "skipped" },
    ] as never);

    expect(await listDayDeliveryStatuses(h.db, DATE2, undefined, [], NOW)).toEqual([]);
    const both = await listDayDeliveryStatuses(h.db, DATE2, undefined, [a.org.id, b.org.id], NOW);
    expect(both.map((r) => [r.customerName, r.status])).toEqual([
      ["Amy", LABEL_STATUS.onHold],
      ["Zara", LABEL_STATUS.delivered],
    ]);
    const healthyOnly = await listDayDeliveryStatuses(h.db, DATE2, "healthy", [a.org.id, b.org.id], NOW);
    expect(healthyOnly.map((r) => r.orderId)).toEqual(["ORD-1"]);
  });
});
