import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { buildAnalyticsScope } from "../metrics/scope.d1";
import {
  getLeadsByStage,
  getLeadStats,
  getLostReasonBreakdown,
  getRenewalsByRound,
  getSourcePerformance,
} from "../leads.service.d1";

const TZ = "America/Toronto";
let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("leads.service.d1", () => {
  it("computes lead stats, stages, lost reasons, source performance, renewals by round, and org scope", async () => {
    const at = Date.parse("2026-03-10T16:00:00Z");
    const [srcWeb] = await h.db.insert(s.leadSources).values({ key: "web_leads", label: "Website" } as never).returning();
    const [srcRef] = await h.db.insert(s.leadSources).values({ key: "ref_leads", label: "Referral" } as never).returning();

    const m = await seedOrder(h.db, "active");
    const orgId = m.org.id;
    const other = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({ createdAt: at }).where(eq(s.orders.id, m.order.id));

    // 1) Lead created -> converted + renewal round 1 due & renewed
    const [inq1] = await h.db.insert(s.inquiries).values({
      fullName: "Lead One",
      phone: "+16475550001",
      sourceId: srcWeb!.id,
      stage: "converted",
      organizationId: orgId,
      createdAt: at,
    } as never).returning();
    await h.db.insert(s.inquiryActivities).values([
      { inquiryId: inq1!.id, organizationId: orgId, type: "created", details: { origin: "lead" }, createdAt: at },
      { inquiryId: inq1!.id, organizationId: orgId, type: "converted", orderId: m.order.id, createdAt: at + 1 },
      { inquiryId: inq1!.id, organizationId: orgId, type: "renewal_started", orderId: m.order.id, createdAt: at + 2 },
    ] as never);

    // Second order for same user -> rank 2 -> renewed activity lands on round 1 (2 - 1 = 1)
    const [o2] = await h.db.insert(s.orders).values({
      userId: m.user.id,
      organizationId: orgId,
      planId: m.order.planId,
      mealSizeId: m.order.mealSizeId,
      frequencyId: m.order.frequencyId,
      status: "active",
      durationWeeks: 2,
      startDate: "2026-04-01",
      tiffinCount: 10,
      perTiffinPrice: "10.00",
      pricingSnapshot: {},
      total: "100.00",
      createdAt: at + 1000,
      deploymentId: `R2-${m.order.id}`,
      fullName: "Test",
      addressLine: "1 Main",
      city: "Calgary",
      postalCode: "T2T2T2",
    } as never).returning();
    await h.db.insert(s.inquiryActivities).values({
      inquiryId: inq1!.id,
      organizationId: orgId,
      type: "renewed",
      orderId: o2!.id,
      createdAt: at + 3,
    } as never);

    // 2) Lead created -> lost (price) + reopened reinquiry
    const [inq2] = await h.db.insert(s.inquiries).values({
      fullName: "Lead Two",
      phone: "+16475550002",
      sourceId: srcRef!.id,
      stage: "lost",
      lostReason: "price",
      organizationId: orgId,
      createdAt: at,
    } as never).returning();
    await h.db.insert(s.inquiryActivities).values([
      { inquiryId: inq2!.id, organizationId: orgId, type: "created", details: { origin: "lead" }, createdAt: at },
      { inquiryId: inq2!.id, organizationId: orgId, type: "stage_change", toStage: "lost", lostReason: "price", createdAt: at + 1 },
      { inquiryId: inq2!.id, organizationId: orgId, type: "reinquiry", details: { reopened: true }, createdAt: at + 2 },
    ] as never);

    // 3) Direct purchase (origin: purchase)
    const [inq3] = await h.db.insert(s.inquiries).values({
      fullName: "Direct One",
      phone: "+16475550003",
      sourceId: srcWeb!.id,
      stage: "converted",
      organizationId: orgId,
      createdAt: at,
    } as never).returning();
    await h.db.insert(s.inquiryActivities).values([
      { inquiryId: inq3!.id, organizationId: orgId, type: "created", details: { origin: "purchase" }, createdAt: at },
      { inquiryId: inq3!.id, organizationId: orgId, type: "converted", orderId: m.order.id, createdAt: at + 1 },
    ] as never);

    // 4) Other org lead (must not appear)
    const [inqOther] = await h.db.insert(s.inquiries).values({
      fullName: "Other Lead",
      phone: "+16475550009",
      sourceId: srcWeb!.id,
      stage: "new",
      organizationId: other.org.id,
      createdAt: at,
    } as never).returning();
    await h.db.insert(s.inquiryActivities).values({
      inquiryId: inqOther!.id,
      organizationId: other.org.id,
      type: "created",
      details: { origin: "lead" },
      createdAt: at,
    } as never);

    const scope = buildAnalyticsScope({ from: "2026-03-01", to: "2026-03-31" }, [orgId], TZ);
    // total newLeads = 1 (inq1 created) + 1 (inq2 created) + 1 (inq2 reopened) = 3; converted = 1; direct = 1; lost = 1; rate = 33.3%
    expect(await getLeadStats(h.db, scope)).toEqual({
      total: 3,
      converted: 1,
      direct: 1,
      lost: 1,
      conversionRatePct: 33.3,
    });

    const stages = await getLeadsByStage(h.db, scope);
    expect(Object.fromEntries(stages.map((x) => [x.key, x.n]))).toEqual({ converted: 2, lost: 1 });

    expect(await getLostReasonBreakdown(h.db, scope)).toEqual([{ kind: "lead", reason: "Price", n: 1 }]);

    expect(await getSourcePerformance(h.db, scope)).toEqual([
      { key: "ref_leads", source: "Referral", total: 2, converted: 0, direct: 0, lost: 1, conversionRatePct: 0 },
      { key: "web_leads", source: "Website", total: 1, converted: 1, direct: 1, lost: 0, conversionRatePct: 100 },
    ]);

    expect(await getRenewalsByRound(h.db, scope)).toEqual([
      { round: 1, due: 1, renewed: 1, ratePct: 100 },
      { round: 2, due: 0, renewed: 0, ratePct: null },
      { round: 3, due: 0, renewed: 0, ratePct: null },
      { round: 4, due: 0, renewed: 0, ratePct: null },
    ]);

    const empty = buildAnalyticsScope({ from: "2026-03-01", to: "2026-03-31" }, [], TZ);
    expect(await getLeadStats(h.db, empty)).toEqual({ total: 0, converted: 0, direct: 0, lost: 0, conversionRatePct: 0 });
    expect(await getLeadsByStage(h.db, empty)).toEqual([]);
    expect(await getSourcePerformance(h.db, empty)).toEqual([]);
  });
});
