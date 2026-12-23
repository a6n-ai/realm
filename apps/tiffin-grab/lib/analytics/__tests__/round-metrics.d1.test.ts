import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { buildAnalyticsScope } from "../metrics/scope.d1";
import {
  activityScopeWhere,
  firstSaleSql,
  lostSql,
  newLeadsSql,
  renewalNumberSql,
  renewalsDueSql,
  renewedSql,
} from "../round-metrics.d1";

const TZ = "America/Toronto";
let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("round-metrics.d1", () => {
  it("evaluates activityScopeWhere, newLeadsSql, firstSaleSql, lostSql, and renewalNumberSql capped at 4", async () => {
    const at = Date.parse("2026-03-10T16:00:00Z");
    const [src] = await h.db.insert(s.leadSources).values({ key: "rm_src", label: "RM" } as never).returning();
    const m = await seedOrder(h.db, "active");
    const orgId = m.org.id;

    // Create 5 sequential orders for m.user.id so the 5th order has rank 5 -> renewed caps to min(5 - 1, 4) = 4
    const orderIds: string[] = [m.order.id];
    await h.db.update(s.orders).set({ createdAt: at }).where(eq(s.orders.id, m.order.id));
    for (let i = 1; i < 5; i++) {
      const [o] = await h.db.insert(s.orders).values({
        userId: m.user.id,
        organizationId: orgId,
        planId: m.order.planId,
        mealSizeId: m.order.mealSizeId,
        frequencyId: m.order.frequencyId,
        status: "active",
        durationWeeks: 1,
        startDate: `2026-04-0${i}`,
        tiffinCount: 5,
        perTiffinPrice: "10.00",
        pricingSnapshot: {},
        total: "50.00",
        createdAt: at + i * 1000,
        deploymentId: `RM-${m.order.id}-${i}`,
        fullName: "Test",
        addressLine: "1 Main",
        city: "Calgary",
        postalCode: "T2T2T2",
      } as never).returning();
      orderIds.push(o!.id);
    }

    const [plan] = await h.db.select().from(s.plans).where(eq(s.plans.id, m.order.planId));
    const [size] = await h.db.select().from(s.mealSizes).where(eq(s.mealSizes.id, m.order.mealSizeId));
    const [inq] = await h.db.insert(s.inquiries).values({
      fullName: "Round Lead",
      phone: "+16475559999",
      sourceId: src!.id,
      stage: "converted",
      planInterest: plan!.key,
      mealSizeInterest: size!.id,
      organizationId: null, // tests fallback to activity.organizationId
      createdAt: at,
    } as never).returning();

    await h.db.insert(s.inquiryActivities).values([
      { inquiryId: inq!.id, organizationId: orgId, type: "created", details: { origin: "lead" }, createdAt: at },
      { inquiryId: inq!.id, organizationId: orgId, type: "reinquiry", details: { reopened: true }, createdAt: at + 1 },
      { inquiryId: inq!.id, organizationId: orgId, type: "converted", orderId: orderIds[0], createdAt: at + 2 },
      { inquiryId: inq!.id, organizationId: orgId, type: "stage_change", toStage: "lost", details: { renewalStatusTo: "not_renewed" }, createdAt: at + 3 },
      { inquiryId: inq!.id, organizationId: orgId, type: "renewal_started", orderId: orderIds[3], createdAt: at + 4 },
      { inquiryId: inq!.id, organizationId: orgId, type: "renewed", orderId: orderIds[4], createdAt: at + 5 },
    ] as never);

    const scope = buildAnalyticsScope({ from: "2026-03-01", to: "2026-03-31", plan: plan!.key, mealSize: size!.key }, [orgId], TZ);
    const rows = await h.db
      .select({
        type: s.inquiryActivities.type,
        isNewLead: sql<number>`${newLeadsSql}`,
        isLeadSale: sql<number>`${firstSaleSql("lead")}`,
        isDirectSale: sql<number>`${firstSaleSql("direct")}`,
        isLeadLost: sql<number>`${lostSql("lead")}`,
        isRenewalLost: sql<number>`${lostSql("renewal")}`,
        isDue: sql<number>`${renewalsDueSql}`,
        isRenewed: sql<number>`${renewedSql}`,
      })
      .from(s.inquiryActivities)
      .innerJoin(s.inquiries, eq(s.inquiries.id, s.inquiryActivities.inquiryId))
      .where(activityScopeWhere(scope));

    expect(rows.filter((r) => Number(r.isNewLead))).toHaveLength(2);
    expect(rows.filter((r) => Number(r.isLeadSale))).toHaveLength(1);
    expect(rows.filter((r) => Number(r.isDirectSale))).toHaveLength(0);
    expect(rows.filter((r) => Number(r.isLeadLost))).toHaveLength(1);
    expect(rows.filter((r) => Number(r.isRenewalLost))).toHaveLength(1);
    expect(rows.filter((r) => Number(r.isDue))).toHaveLength(1);
    expect(rows.filter((r) => Number(r.isRenewed))).toHaveLength(1);

    const roundRows = await h.db
      .select({ type: s.inquiryActivities.type, round: renewalNumberSql })
      .from(s.inquiryActivities)
      .innerJoin(s.inquiries, eq(s.inquiries.id, s.inquiryActivities.inquiryId))
      .innerJoin(s.orders, eq(s.orders.id, s.inquiryActivities.orderId))
      .where(and(eq(s.inquiryActivities.inquiryId, inq!.id), sql`${s.inquiryActivities.type} in ('renewal_started', 'renewed')`));
    expect(roundRows.map((r) => ({ type: r.type, round: Number(r.round) }))).toEqual([
      { type: "renewal_started", round: 4 },
      { type: "renewed", round: 4 },
    ]);

    const empty = buildAnalyticsScope({ from: "2026-03-01", to: "2026-03-31" }, [], TZ);
    expect(
      await h.db
        .select({ id: s.inquiryActivities.id })
        .from(s.inquiryActivities)
        .innerJoin(s.inquiries, eq(s.inquiries.id, s.inquiryActivities.inquiryId))
        .where(activityScopeWhere(empty)),
    ).toEqual([]);
  });
});
