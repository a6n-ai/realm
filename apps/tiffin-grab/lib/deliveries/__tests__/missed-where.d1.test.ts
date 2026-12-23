import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { hasMissedDeliveries, missedPublicIdsOn, missedWhere } from "../missed-where.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

const TODAY = "2026-12-15";
const PAST = "2026-12-10";
const PAST2 = "2026-12-11";
const FUTURE = "2026-12-20";
const CUTOFF = Date.UTC(2026, 11, 9);

describe("missed-where.d1", () => {
  it("flags past scheduled rows with units > 0 on running/done orders and ignores completed, zero-unit, merged, compensated, cancelled or future rows", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "cancelled");
    const c = await seedOrder(h.db, "pending");

    const [missed, compTarget, mergedTarget] = await h.db.insert(s.deliveries).values([
      { orderId: a.order.id, organizationId: a.org.id, deliveryDate: PAST, status: "scheduled", cutoffAt: CUTOFF, tiffinUnits: 1 },
      { orderId: a.order.id, organizationId: a.org.id, deliveryDate: PAST2, status: "scheduled", cutoffAt: CUTOFF, tiffinUnits: 1 },
      { orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2026-12-12", status: "scheduled", cutoffAt: CUTOFF, tiffinUnits: 1 },
    ] as never).returning();

    await h.db.insert(s.deliveries).values([
      // Completed via OptimoRoute -> not missed
      { orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2026-12-08", status: "scheduled", cutoffAt: CUTOFF, tiffinUnits: 1, optimoCompletionStatus: "success" },
      // Zero units -> not missed
      { orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2026-12-07", status: "scheduled", cutoffAt: CUTOFF, tiffinUnits: 0 },
      // Merged away -> not missed
      { orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2026-12-06", status: "scheduled", cutoffAt: CUTOFF, tiffinUnits: 1, mergedIntoDeliveryId: mergedTarget!.id },
      // Compensated by a complimentary row -> compTarget is not missed
      { orderId: a.order.id, organizationId: a.org.id, deliveryDate: FUTURE, status: "scheduled", cutoffAt: CUTOFF, tiffinUnits: 1, complimentaryForDeliveryId: compTarget!.id },
      // Paused / today / cancelled-order / pending-order -> not missed
      { orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2026-12-05", status: "paused", cutoffAt: CUTOFF, tiffinUnits: 1 },
      { orderId: a.order.id, organizationId: a.org.id, deliveryDate: TODAY, status: "scheduled", cutoffAt: CUTOFF, tiffinUnits: 1 },
      { orderId: b.order.id, organizationId: b.org.id, deliveryDate: PAST, status: "scheduled", cutoffAt: CUTOFF, tiffinUnits: 1 },
      { orderId: c.order.id, organizationId: c.org.id, deliveryDate: PAST, status: "scheduled", cutoffAt: CUTOFF, tiffinUnits: 1 },
    ] as never);

    const ids = await missedPublicIdsOn(h.db, PAST, TODAY);
    expect(ids.has(missed!.id)).toBe(true);
    expect(ids.size).toBe(1);

    const compIds = await missedPublicIdsOn(h.db, PAST2, TODAY);
    expect(compIds.has(compTarget!.id)).toBe(false);

    const hasA = await h.db.select({ id: s.orders.id }).from(s.orders).where(and(eq(s.orders.id, a.order.id), hasMissedDeliveries(TODAY)));
    const hasB = await h.db.select({ id: s.orders.id }).from(s.orders).where(and(eq(s.orders.id, b.order.id), hasMissedDeliveries(TODAY)));
    const hasC = await h.db.select({ id: s.orders.id }).from(s.orders).where(and(eq(s.orders.id, c.order.id), hasMissedDeliveries(TODAY)));
    expect(hasA).toHaveLength(1);
    expect(hasB).toHaveLength(0);
    expect(hasC).toHaveLength(0);
  });

  it("missedWhere scopes by visible organizations and fails closed on empty scope", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    const [da] = await h.db.insert(s.deliveries).values({ orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2026-12-09", status: "scheduled", cutoffAt: CUTOFF, tiffinUnits: 1 } as never).returning();
    await h.db.insert(s.deliveries).values({ orderId: b.order.id, organizationId: b.org.id, deliveryDate: "2026-12-09", status: "scheduled", cutoffAt: CUTOFF, tiffinUnits: 1 } as never);

    const onlyA = await h.db.select({ id: s.deliveries.id }).from(s.deliveries).innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId)).where(missedWhere(TODAY, [a.org.id]));
    expect(onlyA.map((r) => r.id)).toEqual([da!.id]);

    const none = await h.db.select({ id: s.deliveries.id }).from(s.deliveries).innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId)).where(missedWhere(TODAY, []));
    expect(none).toEqual([]);
  });
});
