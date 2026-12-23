import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { buildAnalyticsScope } from "../metrics/scope.d1";
import { getDailyScorecard, getTrialToPlanConversion } from "../overview.service.d1";

const TZ = "America/Toronto";
const at = (iso: string) => Date.parse(iso);
let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("overview.service.d1", () => {
  it("computes trial-to-plan conversion with 14-day window, unpaid conversion, cancelled trials, timezone booking date, and org scope", async () => {
    const NOW = at("2026-04-15T16:00:00Z");
    const scope = buildAnalyticsScope({ from: "2026-03-01", to: "2026-03-31" }, "all", TZ, NOW);

    const closed = await seedOrder(h.db, "active");
    const orgId = closed.org.id;

    const mkTrial = async (opts: { status?: "active" | "cancelled"; startDate: string; lastDelivery: string; paid?: boolean; org?: string }) => {
      const m = await seedOrder(h.db, opts.status ?? "active");
      const targetOrg = opts.org ?? orgId;
      await h.db.update(s.orders).set({ organizationId: targetOrg, trialLength: 3, startDate: opts.startDate, total: "30.00", pricingSnapshot: { total: 30 } }).where(eq(s.orders.id, m.order.id));
      await h.db.insert(s.deliveries).values({ orderId: m.order.id, organizationId: targetOrg, deliveryDate: opts.lastDelivery, status: "scheduled", cutoffAt: NOW, tiffinUnits: 1 } as never);
      if (opts.paid) {
        await h.db.insert(s.payments).values({ orderId: m.order.id, organizationId: targetOrg, amount: "30.00", status: "paid", method: "stripe", capturedAt: NOW } as never);
      }
      return m;
    };

    const mkFollowup = async (trial: Awaited<ReturnType<typeof seedOrder>>, opts: { status: "pending" | "cancelled" | "active"; startDate: string; lastDelivery: string; bookedAt: string }) => {
      const [o] = await h.db.insert(s.orders).values({
        userId: trial.user.id,
        organizationId: trial.order.organizationId,
        planId: trial.order.planId,
        mealSizeId: trial.order.mealSizeId,
        frequencyId: trial.order.frequencyId,
        status: opts.status,
        durationWeeks: 1,
        startDate: opts.startDate,
        tiffinCount: 5,
        perTiffinPrice: "10.00",
        pricingSnapshot: {},
        total: "50.00",
        createdAt: at(opts.bookedAt),
        deploymentId: `F-${Math.random().toString(36).slice(2)}`,
        fullName: "Test",
        addressLine: "1 Main",
        city: "Calgary",
        postalCode: "T2T2T2",
      } as never).returning();
      await h.db.insert(s.deliveries).values({ orderId: o!.id, organizationId: trial.order.organizationId, deliveryDate: opts.lastDelivery, status: "scheduled", cutoffAt: NOW, tiffinUnits: 1 } as never);
    };

    await h.db.update(s.orders).set({ trialLength: 3, startDate: "2026-03-02", total: "30.00", pricingSnapshot: { total: 30 } }).where(eq(s.orders.id, closed.order.id));
    await h.db.insert(s.deliveries).values({ orderId: closed.order.id, organizationId: orgId, deliveryDate: "2026-03-04", status: "scheduled", cutoffAt: NOW, tiffinUnits: 1 } as never);
    await h.db.insert(s.payments).values({ orderId: closed.order.id, organizationId: orgId, amount: "30.00", status: "paid", method: "stripe", capturedAt: NOW } as never);

    // Unpaid later plan counts as converted; cancelled-unpaid trial ignored; Feb trial booked in Mar (Toronto Mar 31 23:30 = Apr 1 03:30Z? Use Mar 3 16:00Z -> Mar 3 Toronto).
    const unpaidConv = await mkTrial({ startDate: "2026-03-02", lastDelivery: "2026-03-04", paid: true });
    await mkFollowup(unpaidConv, { status: "pending", startDate: "2026-03-09", lastDelivery: "2026-03-20", bookedAt: "2026-03-06T16:00:00Z" });

    const cancelledPaidTrial = await mkTrial({ status: "cancelled", startDate: "2026-03-02", lastDelivery: "2026-03-04", paid: true });
    void cancelledPaidTrial; // cancelled-but-paid trial counts as ran -> eligible (not converted)

    const cancelledUnpaid = await mkTrial({ status: "cancelled", startDate: "2026-03-02", lastDelivery: "2026-03-04", paid: false });
    void cancelledUnpaid;

    const openWindow = await mkTrial({ startDate: "2026-03-30", lastDelivery: "2026-03-31", paid: true });
    void openWindow;

    const otherOrg = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({ trialLength: 3, startDate: "2026-03-02" }).where(eq(s.orders.id, otherOrg.order.id));
    await h.db.insert(s.deliveries).values({ orderId: otherOrg.order.id, organizationId: otherOrg.org.id, deliveryDate: "2026-03-04", status: "scheduled", cutoffAt: NOW, tiffinUnits: 1 } as never);

    // On Apr 10: closed + unpaidConv + cancelledPaidTrial = 3 eligible (1 converted); openWindow is open (1)
    const orgScope = { ...scope, orgIds: [orgId], visible: [orgId] as string[] };
    expect(await getTrialToPlanConversion(h.db, orgScope, at("2026-04-10T16:00:00Z"))).toMatchObject({
      eligible: 3,
      converted: 1,
      open: 1,
      conversionRatePct: 33.3,
    });

    // Empty scope fails closed
    expect(await getTrialToPlanConversion(h.db, { ...scope, orgIds: [], visible: [] }, NOW)).toMatchObject({
      eligible: 0,
      converted: 0,
      open: 0,
      conversionRatePct: null,
    });
  });

  it("builds the daily scorecard from each tab's per-day query, newest first, and refuses long ranges", async () => {
    const NOW = at("2026-03-06T16:00:00Z");
    const m = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({ createdAt: at("2026-03-03T16:00:00Z") }).where(eq(s.orders.id, m.order.id));
    const scope = buildAnalyticsScope({ from: "2026-03-01", to: "2026-03-05" }, "all", TZ, NOW);

    const rows = (await getDailyScorecard(h.db, scope, { now: NOW }))!;
    expect(rows.map((r) => r.date)).toEqual(["2026-03-05", "2026-03-04", "2026-03-03", "2026-03-02", "2026-03-01"]);
    expect(rows.find((r) => r.date === "2026-03-03")!.orders).toBeGreaterThanOrEqual(1);
    expect(rows.find((r) => r.date === "2026-03-02")!.orders).toBe(0);
    expect(rows.every((r) => typeof r.profit === "number")).toBe(true);

    const none = buildAnalyticsScope({ from: "2026-03-01", to: "2026-03-05" }, [], TZ, NOW);
    const hidden = (await getDailyScorecard(h.db, none, { now: NOW }))!;
    expect(hidden.every((r) => r.orders === 0 && r.profit === null)).toBe(true);

    const long = buildAnalyticsScope({ from: "2025-01-01", to: "2026-03-05" }, "all", TZ, NOW);
    expect(await getDailyScorecard(h.db, long, { now: NOW })).toBeNull();
  });
});
