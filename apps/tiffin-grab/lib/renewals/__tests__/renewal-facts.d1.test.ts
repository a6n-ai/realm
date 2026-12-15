import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as s from "@/db/d1/schema";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import { loadPlanFacts, ownerIdOf, renewalOf, visibleTo } from "../renewal-facts.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

let seq = 0;
const tag = () => `${Date.now().toString(36)}_${(seq += 1)}`;

async function seedCustomOrder(opts: {
  userId: string;
  orgId: string;
  planId: string;
  mealSizeId: string;
  frequencyId: string;
  status: "pending" | "active" | "waitlisted" | "cancelled" | "paused" | "completed";
  startDate: string;
  createdAt?: number;
  trialLength?: number | null;
  currentOwner?: string | null;
}) {
  const [row] = await h.db.insert(s.orders).values({
    userId: opts.userId,
    organizationId: opts.orgId,
    planId: opts.planId,
    mealSizeId: opts.mealSizeId,
    frequencyId: opts.frequencyId,
    status: opts.status,
    durationWeeks: 4,
    trialLength: opts.trialLength ?? null,
    startDate: opts.startDate,
    tiffinCount: 20,
    perTiffinPrice: "10.00",
    pricingSnapshot: {},
    total: "200.00",
    deploymentId: `DRF-${tag()}`,
    fullName: "Test Customer",
    addressLine: "1 Main",
    city: "Calgary",
    postalCode: "T2T2T2",
    currentOwner: opts.currentOwner ?? null,
    createdAt: opts.createdAt ?? Date.now(),
  } as never).returning();
  return row!;
}

describe("renewal-facts.d1", () => {
  it("loads plan facts, delivery lasts, paid status, cross-org renewals, trial rules, and track overrides", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "completed");
    const other = await seedOrder(h.db, "active");

    const [healthyPlan] = await h.db.insert(s.plans).values({ key: `hl_${tag()}`, name: "Healthy", foodCategory: "healthy", planType: "healthy" } as never).returning();
    const [healthySize] = await h.db.insert(s.mealSizes).values({ key: `hls_${tag()}`, name: "HS", planId: healthyPlan!.id, tier: "medium", kcalMin: 1, kcalMax: 2, basePrice: "10.00" } as never).returning();
    const [src] = await h.db.insert(s.leadSources).values({ key: `src_${tag()}`, label: "Web" } as never).returning();

    // Deliveries on a.order: cancelled delivery must be ignored for `last`.
    await h.db.insert(s.deliveries).values([
      { orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2026-12-25", cutoffAt: 1000, status: "scheduled" },
      { orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2026-12-30", cutoffAt: 1000, status: "cancelled" },
    ] as never);

    // Cross-org later unpaid plan for same customer in same food category.
    const laterUnpaid = await seedCustomOrder({
      userId: a.user.id,
      orgId: b.org.id,
      planId: a.order.planId,
      mealSizeId: a.order.mealSizeId,
      frequencyId: a.order.frequencyId,
      status: "pending",
      startDate: "2027-01-05",
      createdAt: 50_000,
    });
    await h.db.insert(s.deliveries).values({
      orderId: laterUnpaid.id,
      organizationId: b.org.id,
      deliveryDate: "2027-01-25",
      cutoffAt: 1000,
      status: "scheduled",
    } as never);

    // Parallel / different category / cancelled orders must NOT count as renewals of a.order.
    await seedCustomOrder({
      userId: a.user.id,
      orgId: a.org.id,
      planId: healthyPlan!.id,
      mealSizeId: healthySize!.id,
      frequencyId: a.order.frequencyId,
      status: "active",
      startDate: "2027-01-05",
      createdAt: 60_000,
    });
    await seedCustomOrder({
      userId: a.user.id,
      orgId: a.org.id,
      planId: a.order.planId,
      mealSizeId: a.order.mealSizeId,
      frequencyId: a.order.frequencyId,
      status: "cancelled",
      startDate: "2027-01-10",
      createdAt: 70_000,
    });

    // Inquiry tracking on a.order: earliest inquiry wins, and laterBookedAt overrides earlier staff status.
    await h.db.insert(s.inquiries).values([
      {
        fullName: "First Inq",
        sourceId: src!.id,
        currentOrderId: a.order.id,
        renewalStatus: "follow_up",
        renewalStatusSetAt: 10_000,
        renewalStatusSource: "staff",
        renewalFollowUpAt: 20_000,
        createdAt: 1_000,
      },
      {
        fullName: "Second Inq",
        sourceId: src!.id,
        currentOrderId: a.order.id,
        renewalStatus: "not_renewed",
        renewalLostReason: "price",
        renewalStatusSetAt: 90_000,
        renewalStatusSource: "staff",
        createdAt: 2_000,
      },
    ] as never);

    // Trial order renewed only by another trial -> renewal = "none", renewalAny = "waitlisted".
    const trialOrd = await seedCustomOrder({
      userId: b.user.id,
      orgId: b.org.id,
      planId: b.order.planId,
      mealSizeId: b.order.mealSizeId,
      frequencyId: b.order.frequencyId,
      status: "completed",
      startDate: "2027-01-04",
      trialLength: 3,
      createdAt: 10_000,
    });
    const laterTrial = await seedCustomOrder({
      userId: b.user.id,
      orgId: b.org.id,
      planId: b.order.planId,
      mealSizeId: b.order.mealSizeId,
      frequencyId: b.order.frequencyId,
      status: "waitlisted",
      startDate: "2027-01-11",
      trialLength: 3,
      createdAt: 20_000,
    });

    // Paid payment marks paid: true.
    await h.db.insert(s.payments).values({ orderId: trialOrd.id, method: "stripe", status: "paid", amount: "50.00" } as never);

    expect(await loadPlanFacts(h.db, [])).toEqual([]);

    const scoped = await loadPlanFacts(h.db, [a.order.id]);
    expect(scoped.some((p) => p.id === a.order.id)).toBe(true);
    expect(scoped.some((p) => p.id === laterUnpaid.id)).toBe(true);
    expect(scoped.some((p) => p.id === other.order.id)).toBe(false);

    const factA = scoped.find((p) => p.id === a.order.id)!;
    expect(factA.last).toBe("2026-12-25");
    expect(factA.paid).toBe(false);
    expect(factA.renewal).toBe("unpaid");
    expect(factA.laterBookedAtFirst).toBe(50_000);
    expect(factA.laterBookedAtLatest).toBe(50_000);
    // Earliest inquiry had follow_up at 10_000, overridden by later booking at 50_000 -> pending_payment.
    expect(factA.trackStaff).toBe("follow_up");
    expect(factA.track).toBe("pending_payment");

    const all = await loadPlanFacts(h.db);
    const factTrial = all.find((p) => p.id === trialOrd.id)!;
    expect(factTrial.paid).toBe(true);
    expect(factTrial.renewal).toBe("none");
    expect(factTrial.renewalAny).toBe("waitlisted");
    expect(all.find((p) => p.id === laterTrial.id)?.trial).toBe(true);

    // visibleTo scoping
    expect(all.filter(visibleTo([]))).toHaveLength(0);
    expect(all.filter(visibleTo([a.org.id])).every((p) => p.organizationId === a.org.id)).toBe(true);
    expect(all.filter(visibleTo("all")).length).toBeGreaterThanOrEqual(all.length);

    // ownerIdOf
    expect(await ownerIdOf(h.db, a.user.id)).toBe(a.user.id);
    expect(await ownerIdOf(h.db, "usr_missing")).toBeNull();

    // renewalOf pure check
    expect(renewalOf([{ status: "pending", paid: true }])).toBe("renewed");
    expect(renewalOf([{ status: "pending", paid: false }])).toBe("unpaid");
    expect(renewalOf([{ status: "waitlisted", paid: false }])).toBe("waitlisted");
    expect(renewalOf([])).toBe("none");
  });
});
