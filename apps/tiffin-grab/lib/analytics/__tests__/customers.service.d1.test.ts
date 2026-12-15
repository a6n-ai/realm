import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { buildAnalyticsScope } from "../metrics/scope.d1";
import { getCustomerStats, getSignupTrend, getSubscriptionMix, getTopCities } from "../customers.service.d1";

const TZ = "America/Toronto";
const at = (iso: string) => Date.parse(iso);
let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("customers.service.d1", () => {
  it("computes customer stats, Toronto-zoned signup trends, subscription mix, top cities, and org isolation", async () => {
    const NOW = at("2026-04-15T16:00:00Z");
    const inApr = at("2026-04-05T15:00:00Z");

    const a1 = await seedOrder(h.db, "active");
    const orgId = a1.org.id;
    await h.db.update(s.users).set({ city: "Mississauga", createdAt: at("2026-04-01T03:30:00Z") }).where(eq(s.users.id, a1.user.id)); // Mar 31 23:30 EDT
    await h.db.update(s.orders).set({ createdAt: inApr, startDate: "2026-04-06" }).where(eq(s.orders.id, a1.order.id));
    await h.db.insert(s.deliveries).values({ orderId: a1.order.id, organizationId: orgId, deliveryDate: "2026-04-15", status: "paused", cutoffAt: NOW, tiffinUnits: 1 } as never);

    // Second order for same customer (counted once in customers/activeCustomers/topCities)
    const a2 = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({ organizationId: orgId, userId: a1.user.id, createdAt: inApr, startDate: "2026-04-20" }).where(eq(s.orders.id, a2.order.id));

    // Cancelled order for a second customer in org A
    const a3 = await seedOrder(h.db, "cancelled");
    await h.db.update(s.users).set({ city: "Mississauga", createdAt: at("2026-04-01T15:00:00Z") }).where(eq(s.users.id, a3.user.id));
    await h.db.update(s.orders).set({ organizationId: orgId, createdAt: inApr, startDate: "2026-04-06" }).where(eq(s.orders.id, a3.order.id));
    await h.db.insert(s.deliveries).values({ orderId: a3.order.id, organizationId: orgId, deliveryDate: "2026-04-15", status: "paused", cutoffAt: NOW, tiffinUnits: 1 } as never);

    // Running-from-March active order (counts in activeCustomers, NOT customers)
    const running = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({ organizationId: orgId, createdAt: at("2026-03-28T15:00:00Z"), startDate: "2026-03-30" }).where(eq(s.orders.id, running.order.id));
    await h.db.insert(s.deliveries).values({ orderId: running.order.id, organizationId: orgId, deliveryDate: "2026-04-17", status: "scheduled", cutoffAt: NOW, tiffinUnits: 1 } as never);

    // Other org order (must not appear)
    const other = await seedOrder(h.db, "active");
    await h.db.update(s.users).set({ city: "Mississauga" }).where(eq(s.users.id, other.user.id));
    await h.db.update(s.orders).set({ createdAt: inApr, startDate: "2026-04-06" }).where(eq(s.orders.id, other.order.id));
    await h.db.insert(s.deliveries).values({ orderId: other.order.id, organizationId: other.org.id, deliveryDate: "2026-04-15", status: "paused", cutoffAt: NOW, tiffinUnits: 1 } as never);

    const scope = buildAnalyticsScope({ from: "2026-04-01", to: "2026-04-30" }, [orgId], TZ, NOW);
    expect(await getCustomerStats(h.db, scope, NOW)).toEqual({
      customers: 2,
      activeCustomers: 2,
      pausedToday: 1,
      cancelledOrders: 1,
    });
    expect(await getTopCities(h.db, 8, scope)).toEqual([{ city: "Mississauga", n: 2 }]);
    const mix = await getSubscriptionMix(h.db, scope);
    expect(Object.fromEntries(mix.map((m) => [m.key, m.n]))).toEqual({ active: 2, cancelled: 1 });

    const trendScope = buildAnalyticsScope({ from: "2026-03-30", to: "2026-04-02" }, [orgId], TZ, NOW);
    const trend = await getSignupTrend(h.db, trendScope, NOW);
    expect(trend.filter((r) => r.n > 0).map((r) => [r.period, r.n])).toEqual([
      ["Mar 31", 1],
      ["Apr 1", 1],
    ]);

    const empty = buildAnalyticsScope({ from: "2026-04-01", to: "2026-04-30" }, [], TZ, NOW);
    expect(await getCustomerStats(h.db, empty, NOW)).toEqual({ customers: 0, activeCustomers: 0, pausedToday: 0, cancelledOrders: 0 });
    expect(await getSubscriptionMix(h.db, empty)).toEqual([]);
    expect(await getTopCities(h.db, 8, empty)).toEqual([]);
  });
});
