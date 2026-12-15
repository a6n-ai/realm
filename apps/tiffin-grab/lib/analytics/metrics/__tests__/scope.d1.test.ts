import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import {
  buildAnalyticsScope,
  dateWhere,
  dateWhereCalendar,
  intersectOrgs,
  NoClientAccessError,
  noOrgs,
  ordersScope,
  ranOrders,
  resolveAnalyticsScope,
} from "../scope.d1";

const TZ = "America/Toronto";
let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("scope.d1 pure helpers and fail-closed org resolution", () => {
  it("intersects orgs and refuses empty or invisible org scopes", () => {
    expect(intersectOrgs("all", ["A", "B"])).toEqual(["A", "B"]);
    expect(buildAnalyticsScope({ org: "A,B" }, ["A"], TZ).orgIds).toEqual(["A"]);
    expect(noOrgs(buildAnalyticsScope({ org: "B" }, ["A"], TZ))).toBe(true);
    expect(() => resolveAnalyticsScope({}, [], { timezone: TZ })).toThrowError(NoClientAccessError);
    expect(() => resolveAnalyticsScope({ org: "B" }, ["A"], { timezone: TZ })).toThrowError(NoClientAccessError);
    expect(resolveAnalyticsScope({ org: "A,B" }, ["A"], { timezone: TZ }).orgIds).toEqual(["A"]);
  });
});

describe("scope.d1 SQL predicates against D1", () => {
  it("scopes orders by visible orgs, catalog facets, dateWhere, dateWhereCalendar and ranOrders", async () => {
    const a = await seedOrder(h.db, "active");
    const cancelledUnpaid = await seedOrder(h.db, "cancelled");
    const cancelledPaid = await seedOrder(h.db, "cancelled");
    const otherOrg = await seedOrder(h.db, "active");

    await h.db.update(s.orders).set({ organizationId: a.org.id, createdAt: 1_700_000_000_000 }).where(eq(s.orders.id, a.order.id));
    await h.db.update(s.orders).set({ organizationId: a.org.id, createdAt: 1_700_000_000_000 }).where(eq(s.orders.id, cancelledUnpaid.order.id));
    await h.db.update(s.orders).set({ organizationId: a.org.id, createdAt: 1_700_000_000_000 }).where(eq(s.orders.id, cancelledPaid.order.id));
    await h.db.update(s.orders).set({ createdAt: 1_700_000_000_000 }).where(eq(s.orders.id, otherOrg.order.id));

    await h.db.insert(s.payments).values({
      orderId: cancelledPaid.order.id,
      organizationId: a.org.id,
      amount: "200.00",
      status: "paid",
      method: "stripe",
      capturedAt: 1_700_000_000_000,
    } as never);

    const [zone] = await h.db.insert(s.deliveryZones).values({ name: "ScopeZoneA", postalPrefixes: ["M5V"], active: true } as never).returning();
    await h.db.update(s.orders).set({ zoneId: zone!.id }).where(eq(s.orders.id, a.order.id));

    const [plan] = await h.db.select().from(s.plans).where(eq(s.plans.id, a.order.planId));
    const [size] = await h.db.select().from(s.mealSizes).where(eq(s.mealSizes.id, a.order.mealSizeId));

    const emptyScope = buildAnalyticsScope({}, [], TZ);
    expect(await h.db.select({ id: s.orders.id }).from(s.orders).where(ordersScope(emptyScope))).toEqual([]);

    const scoped = buildAnalyticsScope({}, [a.org.id], TZ);
    const ranRows = await h.db
      .select({ id: s.orders.id })
      .from(s.orders)
      .where(and(ordersScope(scoped), ranOrders, dateWhere(s.orders.createdAt, { fromMs: 1_699_000_000_000, toMs: 1_701_000_000_000 })));
    expect(ranRows.map((r) => r.id).sort()).toEqual([a.order.id, cancelledPaid.order.id].sort());

    const faceted = buildAnalyticsScope({ plan: plan!.key, mealSize: size!.key, zone: "ScopeZoneA" }, [a.org.id], TZ);
    const facetedRows = await h.db.select({ id: s.orders.id }).from(s.orders).where(ordersScope(faceted));
    expect(facetedRows.map((r) => r.id)).toEqual([a.order.id]);

    await h.db.insert(s.deliveries).values([
      { orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2026-12-21", status: "scheduled", cutoffAt: 1000 },
      { orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2026-12-25", status: "scheduled", cutoffAt: 1000 },
    ] as never);
    const calRows = await h.db
      .select({ date: s.deliveries.deliveryDate })
      .from(s.deliveries)
      .where(and(eq(s.deliveries.orderId, a.order.id), dateWhereCalendar(s.deliveries.deliveryDate, { fromMs: Date.parse("2026-12-22T12:00:00Z"), toMs: Date.parse("2026-12-26T12:00:00Z"), tz: TZ })));
    expect(calRows.map((r) => r.date)).toEqual(["2026-12-25"]);
  });
});
