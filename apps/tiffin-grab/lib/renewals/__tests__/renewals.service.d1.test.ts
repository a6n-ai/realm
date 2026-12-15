import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import * as s from "@/db/d1/schema";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import type { RenewalRange, RenewalsFilter } from "@/lib/renewals/filters";
import {
  countRenewals,
  countTrackQueues,
  getCustomerRenewal,
  listRenewals,
  listRenewalsForExport,
  listRenewedCustomers,
  listRenewedCustomersForExport,
} from "../renewals.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

let seq = 0;
const tag = () => `${Date.now().toString(36)}_${(seq += 1)}`;

function baseFilter(over: Partial<RenewalsFilter> = {}): RenewalsFilter {
  return {
    tab: "renewals",
    type: "regular",
    track: null,
    followUp: null,
    dateBy: "last",
    ending: null,
    ended: null,
    status: null,
    renewed: null,
    from: null,
    to: null,
    q: "",
    ...over,
  };
}

describe("renewals.service.d1", () => {
  it("lists, counts, exports, and scopes money columns + customer details by org and finance/wallet perms", async () => {
    const today = "2027-03-10";
    const day = { dayStart: Date.parse("2027-03-10T05:00:00Z"), dayEnd: Date.parse("2027-03-11T05:00:00Z") };
    const range: RenewalRange = { by: "last", fromIso: "2027-03-01", toIso: "2027-03-31", fromMs: null, toMs: null };

    const orgA = await seedOrder(h.db, "active");
    const orgB = await seedOrder(h.db, "active");
    const [src] = await h.db.insert(s.leadSources).values({ key: `rns_${tag()}`, label: "Web" } as never).returning();

    const makeOrd = async (opts: {
      userId: string;
      orgId: string;
      planId: string;
      mealSizeId: string;
      frequencyId: string;
      status: "pending" | "active" | "completed" | "paused";
      startDate: string;
      lastDate?: string;
      createdAt: number;
      total: string;
      trialLength?: number | null;
      fullName?: string;
    }) => {
      const [ord] = await h.db.insert(s.orders).values({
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
        total: opts.total,
        deploymentId: `DRN-${tag()}`,
        fullName: opts.fullName ?? "Jane Renew",
        addressLine: "1 Main",
        city: "Calgary",
        postalCode: "T2T2T2",
        createdAt: opts.createdAt,
      } as never).returning();
      if (opts.lastDate) {
        await h.db.insert(s.deliveries).values({
          orderId: ord!.id,
          organizationId: opts.orgId,
          deliveryDate: opts.lastDate,
          cutoffAt: 1000,
          status: "scheduled",
        } as never);
      }
      return ord!;
    };

    // Customer in orgA: plan1 (completed in March, renewed by unpaid pending plan2), plus earlier plan0 in orgA, plus hidden plan in orgB
    const plan0 = await makeOrd({
      userId: orgA.user.id,
      orgId: orgA.org.id,
      planId: orgA.order.planId,
      mealSizeId: orgA.order.mealSizeId,
      frequencyId: orgA.order.frequencyId,
      status: "completed",
      startDate: "2027-01-01",
      lastDate: "2027-01-25",
      createdAt: 10_000,
      total: "150.00",
    });
    const plan1 = await makeOrd({
      userId: orgA.user.id,
      orgId: orgA.org.id,
      planId: orgA.order.planId,
      mealSizeId: orgA.order.mealSizeId,
      frequencyId: orgA.order.frequencyId,
      status: "active",
      startDate: "2027-02-01",
      lastDate: "2027-03-12",
      createdAt: 20_000,
      total: "200.00",
    });
    const plan2Unpaid = await makeOrd({
      userId: orgA.user.id,
      orgId: orgA.org.id,
      planId: orgA.order.planId,
      mealSizeId: orgA.order.mealSizeId,
      frequencyId: orgA.order.frequencyId,
      status: "pending",
      startDate: "2027-03-15",
      lastDate: "2027-04-10",
      createdAt: 30_000,
      total: "220.00",
    });
    await h.db.insert(s.payments).values({ orderId: plan2Unpaid.id, method: "stripe", status: "awaiting_payment", amount: "220.00", createdAt: 31_000 } as never);

    // Lapsed plan in orgA (ended before today, nothing after)
    const lapsedUser = await seedOrder(h.db, "completed");
    const lapsedOrd = await makeOrd({
      userId: lapsedUser.user.id,
      orgId: orgA.org.id,
      planId: orgA.order.planId,
      mealSizeId: orgA.order.mealSizeId,
      frequencyId: orgA.order.frequencyId,
      status: "completed",
      startDate: "2027-02-10",
      lastDate: "2027-03-05",
      createdAt: 25_000,
      total: "180.00",
      fullName: "Lapsed Lou",
    });
    await h.db.insert(s.inquiries).values({
      fullName: "Lapsed Lou",
      sourceId: src!.id,
      currentOrderId: lapsedOrd.id,
      organizationId: orgA.org.id,
      renewalStatus: "follow_up",
      renewalStatusSetAt: 26_000,
      renewalStatusSource: "staff",
      renewalFollowUpAt: day.dayStart + 1000,
    } as never);

    // Order in orgB (must stay invisible to [orgA.org.id])
    const hiddenOrd = await makeOrd({
      userId: orgB.user.id,
      orgId: orgB.org.id,
      planId: orgB.order.planId,
      mealSizeId: orgB.order.mealSizeId,
      frequencyId: orgB.order.frequencyId,
      status: "active",
      startDate: "2027-02-01",
      lastDate: "2027-03-14",
      createdAt: 22_000,
      total: "300.00",
      fullName: "Hidden User",
    });

    // Ledger entries (in cents via Drizzle `"120.00"` -> 12000 cents) & wallet coins + hidden org ledger entry
    await h.db.insert(s.ledgerEntries).values([
      { userId: orgA.user.id, orderId: plan1.id, organizationId: orgA.org.id, direction: "credit", type: "payment", amount: "120.00" },
      { userId: orgA.user.id, orderId: plan1.id, organizationId: orgA.org.id, direction: "debit", type: "refund", amount: "20.00" },
      { userId: orgA.user.id, orderId: hiddenOrd.id, organizationId: orgB.org.id, direction: "credit", type: "payment", amount: "999.00" },
    ] as never);
    await h.db.insert(s.walletLedger).values({ userId: orgA.user.id, direction: "credit", sourceType: "seed", sourceId: `wl_${tag()}`, coins: 42 } as never);

    // Reminders in relayOutbox (one for orgA plan1, one for hidden order in orgB)
    await h.db.insert(s.relayOutbox).values([
      { idempotencyKey: `renewal:${plan1.id}:2027-03-12:5:email`, recipientId: orgA.user.id, recipientEmail: orgA.user.email, stream: "transactional", payload: {}, status: "sent", createdAt: 40_000, nextAttemptAt: 40_000 },
      { idempotencyKey: `renewal:${hiddenOrd.id}:2027-03-14:5:email`, recipientId: orgA.user.id, recipientEmail: orgA.user.email, stream: "transactional", payload: {}, status: "sent", createdAt: 41_000, nextAttemptAt: 41_000 },
    ] as never);

    // 1. Fail-closed empty scope
    expect(await listRenewals(h.db, [], baseFilter(), today, { page: 0, size: 10 }, range, day)).toEqual({ items: [], page: 0, size: 10, total: 0 });
    expect(await countRenewals(h.db, [], "regular", today, range)).toEqual({ plans: 0, renewed: 0, notRenewed: 0, lapsed: 0 });
    expect(await countTrackQueues(h.db, [], baseFilter(), today, range, day)).toEqual({ renew: 0, due: 0, overdue: 0, upcoming: 0, open: 0, closed: 0 });
    expect(await listRenewedCustomers(h.db, [], { renewedWithin: null, q: "" }, { page: 0, size: 10 })).toEqual({ items: [], page: 0, size: 10, total: 0 });
    expect(await getCustomerRenewal(h.db, [], orgA.user.id)).toBeNull();

    // 2. countRenewals with and without finance
    const countsNoFin = await countRenewals(h.db, [orgA.org.id], "regular", today, range, { finance: false });
    expect(countsNoFin).toEqual({ plans: 2, renewed: 0, notRenewed: 0, lapsed: 1 });
    expect("renewedNotPaid" in countsNoFin).toBe(false);

    const countsFin = await countRenewals(h.db, [orgA.org.id], "regular", today, range, { finance: true });
    expect(countsFin).toEqual({ plans: 2, renewed: 0, renewedNotPaid: 1, notRenewed: 0, lapsed: 1 });

    // 3. listRenewals & export: money omitted without finance/wallet, unpaid hidden without finance
    const listNoFin = await listRenewals(h.db, [orgA.org.id], baseFilter(), today, { page: 0, size: 10 }, range, day, { finance: false, wallet: false });
    expect(listNoFin.total).toBe(2);
    const row1NoFin = listNoFin.items.find((r) => r.orderPublicId === plan1.id)!;
    expect(row1NoFin.status).toBe("renewed");
    expect("totalSpent" in row1NoFin).toBe(false);
    expect("walletCoins" in row1NoFin).toBe(false);
    expect(row1NoFin.prevOrderTotal).toBe("150.00");
    expect(row1NoFin.priorPlans).toBe(2);

    const listFin = await listRenewals(h.db, [orgA.org.id], baseFilter(), today, { page: 0, size: 10 }, range, day, { finance: true, wallet: true });
    const row1Fin = listFin.items.find((r) => r.orderPublicId === plan1.id)!;
    expect(row1Fin.status).toBe("unpaid");
    expect(row1Fin.totalSpent).toBe("100.00");
    expect(row1Fin.walletCoins).toBe(42);
    expect((await listRenewalsForExport(h.db, [orgA.org.id], baseFilter({ q: "Jane" }), today, range, day, { finance: true })).map((r) => r.orderPublicId)).toEqual([plan1.id]);

    // 4. countTrackQueues
    const qCounts = await countTrackQueues(h.db, [orgA.org.id], baseFilter(), today, range, day);
    expect(qCounts.due).toBe(1);
    expect(qCounts.open).toBe(2);

    // 5. listRenewedCustomers & export (search uses lower() like lower())
    await h.db.update(s.users).set({ name: "Jane Renew" }).where(eq(s.users.id, orgA.user.id));
    const custPage = await listRenewedCustomers(h.db, [orgA.org.id], { renewedWithin: null, q: "jane" }, { page: 0, size: 10 }, { finance: true });
    expect(custPage.total).toBe(1);
    expect(custPage.items[0]).toMatchObject({
      customerPublicId: orgA.user.id,
      plans: 4,
      renewals: 2,
      totalSpent: "100.00",
    });
    expect("totalSpent" in (await listRenewedCustomersForExport(h.db, [orgA.org.id], { renewedWithin: null, q: "" }, { finance: false }))[0]!).toBe(false);

    // 6. getCustomerRenewal
    expect(await getCustomerRenewal(h.db, [orgB.org.id], orgA.user.id)).toBeNull();
    const detailNoFin = await getCustomerRenewal(h.db, [orgA.org.id], orgA.user.id, { finance: false, wallet: false });
    expect(detailNoFin).not.toBeNull();
    expect("totalSpent" in detailNoFin!).toBe(false);
    expect("walletCoins" in detailNoFin!).toBe(false);
    expect(detailNoFin!.plans.find((p) => p.orderPublicId === plan1.id)!.next).toBe("renewed");
    expect("unpaidPaymentPublicId" in detailNoFin!.plans.find((p) => p.orderPublicId === plan2Unpaid.id)!).toBe(false);
    // Only visible org's reminders are kept
    expect(detailNoFin!.reminders.map((r) => r.orderPublicId)).toEqual([plan1.id]);

    const detailFin = await getCustomerRenewal(h.db, [orgA.org.id], orgA.user.id, { finance: true, wallet: true });
    expect(detailFin!.totalSpent).toBe("100.00");
    expect(detailFin!.walletCoins).toBe(42);
    expect(detailFin!.plans.find((p) => p.orderPublicId === plan1.id)!.next).toBe("unpaid");
    expect(detailFin!.plans.find((p) => p.orderPublicId === plan2Unpaid.id)!.unpaidPaymentPublicId).toBeTruthy();
    expect(plan0.id).toBeTruthy();
  });
});
