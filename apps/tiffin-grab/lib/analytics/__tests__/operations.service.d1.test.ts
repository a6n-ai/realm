import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { buildAnalyticsScope } from "../metrics/scope.d1";
import {
  getDeliveriesDaily,
  getDeliveryStatusMix,
  getOperationsStats,
  getRouteLoadByDriver,
} from "../operations.service.d1";

const TZ = "America/Toronto";
let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("operations.service.d1", () => {
  it("computes delivery stats, status mix, route load by driver, daily breakdown, and org scope", async () => {
    const a = await seedOrder(h.db, "active");
    const other = await seedOrder(h.db, "active");

    await h.db.insert(s.deliveries).values([
      { orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2026-03-10", status: "scheduled", routeDriverName: "Ravi", cutoffAt: 1000 },
      { orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2026-03-11", status: "skipped", routeDriverName: "Ravi", cutoffAt: 1000 },
      { orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2026-03-12", status: "cancelled", routeDriverName: "Sam", cutoffAt: 1000 },
      { orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2026-03-13", status: "paused", cutoffAt: 1000 },
      // Outside range
      { orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2026-04-01", status: "scheduled", routeDriverName: "Ravi", cutoffAt: 1000 },
      // Other org
      { orderId: other.order.id, organizationId: other.org.id, deliveryDate: "2026-03-10", status: "scheduled", routeDriverName: "Other", cutoffAt: 1000 },
    ] as never);

    const scope = buildAnalyticsScope({ from: "2026-03-01", to: "2026-03-31" }, [a.org.id], TZ);
    expect(await getOperationsStats(h.db, scope)).toEqual({
      totalDeliveries: 4,
      skipped: 1,
      cancelled: 1,
      skipRatePct: 25,
    });
    const mix = await getDeliveryStatusMix(h.db, scope);
    expect(Object.fromEntries(mix.map((m) => [m.key, m.n]))).toEqual({
      scheduled: 1,
      skipped: 1,
      cancelled: 1,
      paused: 1,
    });
    expect(await getRouteLoadByDriver(h.db, 10, scope)).toEqual([
      { driver: "Ravi", n: 2 },
      { driver: "Sam", n: 1 },
    ]);
    expect(await getDeliveriesDaily(h.db, scope)).toEqual([
      { iso: "2026-03-10", scheduled: 1, paused: 0, skipped: 0, cancelled: 0 },
      { iso: "2026-03-11", scheduled: 0, paused: 0, skipped: 1, cancelled: 0 },
      { iso: "2026-03-12", scheduled: 0, paused: 0, skipped: 0, cancelled: 1 },
      { iso: "2026-03-13", scheduled: 0, paused: 1, skipped: 0, cancelled: 0 },
    ]);

    const empty = buildAnalyticsScope({ from: "2026-03-01", to: "2026-03-31" }, [], TZ);
    expect(await getOperationsStats(h.db, empty)).toEqual({ totalDeliveries: 0, skipped: 0, cancelled: 0, skipRatePct: 0 });
    expect(await getDeliveryStatusMix(h.db, empty)).toEqual([]);
    expect(await getRouteLoadByDriver(h.db, 10, empty)).toEqual([]);
    expect(await getDeliveriesDaily(h.db, empty)).toEqual([]);
  });
});
