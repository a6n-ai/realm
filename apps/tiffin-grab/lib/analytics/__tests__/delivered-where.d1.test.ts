import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { buildAnalyticsScope } from "../metrics/scope.d1";
import { deliveredWhere } from "../delivered-where.d1";

const TZ = "America/Toronto";
let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("delivered-where.d1", () => {
  it("matches scheduled+success deliveries, excludes WP-migrated without captured plan payment, and enforces org scope", async () => {
    const a = await seedOrder(h.db, "active");
    const wpUnpaid = await seedOrder(h.db, "active");
    const other = await seedOrder(h.db, "active");

    await h.db.update(s.orders).set({ organizationId: a.org.id, pricingSnapshot: { wordpress: { id: 1 } } }).where(eq(s.orders.id, wpUnpaid.order.id));
    await h.db.insert(s.deliveries).values([
      { orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2026-03-10", status: "scheduled", optimoCompletionStatus: "success", cutoffAt: 1000, tiffinUnits: 1 },
      { orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2026-03-11", status: "paused", optimoCompletionStatus: "success", cutoffAt: 1000, tiffinUnits: 1 },
      { orderId: wpUnpaid.order.id, organizationId: a.org.id, deliveryDate: "2026-03-10", status: "scheduled", optimoCompletionStatus: "success", cutoffAt: 1000, tiffinUnits: 1 },
      { orderId: other.order.id, organizationId: other.org.id, deliveryDate: "2026-03-10", status: "scheduled", optimoCompletionStatus: "success", cutoffAt: 1000, tiffinUnits: 1 },
    ] as never);

    const scope = buildAnalyticsScope({}, [a.org.id], TZ);
    const rows = await h.db
      .select({ orderId: s.deliveries.orderId, date: s.deliveries.deliveryDate })
      .from(s.deliveries)
      .innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId))
      .where(deliveredWhere(scope, "2026-03-01", "2026-03-31"));
    expect(rows).toEqual([{ orderId: a.order.id, date: "2026-03-10" }]);
  });
});
