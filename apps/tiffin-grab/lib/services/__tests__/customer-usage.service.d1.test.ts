import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { getCustomerUsage } from "../customer-usage.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

describe("customer-usage.service.d1", () => {
  it("computes delivered tiffins, subscriptions, net spend, and savings within [from, to] in timezone", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    const from = Date.UTC(2026, 11, 1);
    const to = Date.UTC(2026, 11, 31, 23, 59, 59);
    await h.db.insert(s.deliveries).values([
      { orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2026-12-10", cutoffAt: from, status: "scheduled", optimoCompletionStatus: "success", tiffinUnits: 2, fullName: "Test", addressLine: "1 Main", city: "Calgary", postalCode: "T2T2T2" },
      { orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2026-12-11", cutoffAt: from, status: "paused", optimoCompletionStatus: "success", tiffinUnits: 1, fullName: "Test", addressLine: "1 Main", city: "Calgary", postalCode: "T2T2T2" },
      { orderId: b.order.id, organizationId: b.org.id, deliveryDate: "2026-12-10", cutoffAt: from, status: "scheduled", optimoCompletionStatus: "success", tiffinUnits: 5, fullName: "Test", addressLine: "1 Main", city: "Calgary", postalCode: "T2T2T2" },
    ] as never);
    await h.db.insert(s.ledgerEntries).values([
      { userId: a.user.id, orderId: a.order.id, direction: "credit", type: "payment", amount: "100.00", createdAt: from + 1000 },
      { userId: a.user.id, orderId: a.order.id, direction: "debit", type: "refund", amount: "25.50", createdAt: from + 2000 },
      { userId: a.user.id, orderId: a.order.id, direction: "debit", type: "discount", amount: "15.25", createdAt: from + 3000 },
    ] as never);

    const summary = await getCustomerUsage(h.db, a.user.id, from, to, "UTC");
    expect(summary.tiffinsDelivered).toBe(2);
    expect(summary.subscriptionCount).toBe(1);
    expect(summary.plans).toEqual([{ name: "Plan", orders: 1 }]);
    expect(summary.totalSpent).toBe("74.50");
    expect(summary.totalSaved).toBe("15.25");
  });
});
