import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as s from "@/db/d1/schema";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import { UNASSIGNED_OWNER } from "@/lib/list/presets";
import { recommendedRenewals } from "../next-renewal.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

let seq = 0;
const tag = () => `${Date.now().toString(36)}_${(seq += 1)}`;

describe("next-renewal.service.d1", () => {
  it("ranks overdue, due, ending-soon, and recently-lapsed plans while respecting owner, org scope, and finance gating", async () => {
    const today = "2027-02-10";
    const dayStart = Date.parse("2027-02-10T05:00:00Z");
    const dayEnd = Date.parse("2027-02-11T05:00:00Z");
    const day = { dayStart, dayEnd };

    const a = await seedOrder(h.db, "active");
    const otherOrg = await seedOrder(h.db, "active");
    const [src] = await h.db.insert(s.leadSources).values({ key: `nr_${tag()}`, label: "Web" } as never).returning();
    const [staff] = await h.db.insert(s.users).values({
      email: `stf_${tag()}@example.com`,
      name: "Rep",
      role: "admin",
      bauthCreatedAt: new Date(),
      bauthUpdatedAt: new Date(),
    } as never).returning();

    const makeOrder = async (opts: {
      orgId?: string;
      status?: "active" | "completed" | "paused";
      lastDate: string;
      owner?: string | null;
      followUpAt?: number | null;
      trackStatus?: "follow_up" | "not_renewed" | null;
    }) => {
      const [ord] = await h.db.insert(s.orders).values({
        userId: a.user.id,
        organizationId: opts.orgId ?? a.org.id,
        planId: a.order.planId,
        mealSizeId: a.order.mealSizeId,
        frequencyId: a.order.frequencyId,
        status: opts.status ?? "active",
        durationWeeks: 4,
        startDate: "2027-01-01",
        tiffinCount: 20,
        perTiffinPrice: "10.00",
        pricingSnapshot: {},
        total: "200.00",
        deploymentId: `DNR-${tag()}`,
        fullName: "Queue Customer",
        addressLine: "1 Main",
        city: "Calgary",
        postalCode: "T2T2T2",
        currentOwner: opts.owner ?? null,
      } as never).returning();
      await h.db.insert(s.deliveries).values({
        orderId: ord!.id,
        organizationId: opts.orgId ?? a.org.id,
        deliveryDate: opts.lastDate,
        cutoffAt: 1000,
        status: "scheduled",
      } as never);
      if (opts.followUpAt !== undefined || opts.trackStatus !== undefined) {
        await h.db.insert(s.inquiries).values({
          fullName: "Queue Customer",
          sourceId: src!.id,
          currentOrderId: ord!.id,
          renewalStatus: opts.trackStatus ?? null,
          renewalStatusSetAt: opts.trackStatus ? 1000 : null,
          renewalStatusSource: opts.trackStatus ? "staff" : null,
          renewalFollowUpAt: opts.followUpAt ?? null,
          renewalLostReason: opts.trackStatus === "not_renewed" ? "price" : null,
        } as never);
      }
      return ord!;
    };

    const overdue = await makeOrder({ lastDate: "2027-03-01", owner: staff!.id, followUpAt: dayStart - 1000, trackStatus: "follow_up" });
    const due = await makeOrder({ lastDate: "2027-03-01", owner: staff!.id, followUpAt: dayStart + 1000, trackStatus: "follow_up" });
    const endingSoon = await makeOrder({ lastDate: "2027-02-12", owner: null });
    const lapsedRecent = await makeOrder({ status: "completed", lastDate: "2027-02-05", owner: null });
    // Excluded: upcoming follow-up, closed track, other org
    await makeOrder({ lastDate: "2027-02-12", followUpAt: dayEnd + 1000, trackStatus: "follow_up" });
    await makeOrder({ lastDate: "2027-02-12", followUpAt: dayStart - 1000, trackStatus: "not_renewed" });
    await makeOrder({ orgId: otherOrg.org.id, lastDate: "2027-02-12" });

    // Empty scope fails closed
    expect(await recommendedRenewals(h.db, { visible: [], owner: null }, today, day, 10, { finance: false })).toEqual({ rows: [], total: 0 });

    // Unknown owner fails closed
    expect(await recommendedRenewals(h.db, { visible: [a.org.id], owner: "usr_nope" }, today, day, 10, { finance: false })).toEqual({ rows: [], total: 0 });

    // All owners in a.org
    const res = await recommendedRenewals(h.db, { visible: [a.org.id], owner: null }, today, day, 3, { finance: false });
    expect(res.total).toBe(4);
    expect(res.rows.map((r) => [r.orderPublicId, r.reason])).toEqual([
      [overdue.id, "overdue"],
      [due.id, "due"],
      [endingSoon.id, "renew"],
    ]);
    // Money omitted when finance: false
    expect("totalSpent" in res.rows[0]!).toBe(false);
    expect("walletCoins" in res.rows[0]!).toBe(false);

    // Specific owner & UNASSIGNED_OWNER
    const byStaff = await recommendedRenewals(h.db, { visible: [a.org.id], owner: staff!.id }, today, day, 10, { finance: true, wallet: true });
    expect(byStaff.rows.map((r) => r.orderPublicId)).toEqual([overdue.id, due.id]);
    expect(byStaff.rows[0]!.totalSpent).toBe("0.00");
    expect(byStaff.rows[0]!.walletCoins).toBe(0);

    const unassigned = await recommendedRenewals(h.db, { visible: [a.org.id], owner: UNASSIGNED_OWNER }, today, day, 10);
    expect(unassigned.rows.map((r) => r.orderPublicId)).toEqual([endingSoon.id, lapsedRecent.id]);
  });
});
