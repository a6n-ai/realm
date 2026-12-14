import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { eq as condEq } from "@foundry/commons/model/condition";
import { DAY_MS } from "@foundry/commons/util/dates";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { nextOrder, orderQueueCount, upNextOrders, type NextOrderReason } from "../next-order.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

const TODAY = "2026-12-15";
const NOW = Date.UTC(2026, 11, 15, 12);

describe("next-order.service.d1", () => {
  it("ranks verify > overdue > missed > flagged > pending, hydrates payments, cycles with wrap, and respects hidePayments/condition/visible", async () => {
    const [org] = await h.db.insert(s.organization).values({ name: "Queue Org", clientCode: "qorg" } as never).returning();
    const [otherOrg] = await h.db.insert(s.organization).values({ name: "Other Queue Org", clientCode: "oqorg" } as never).returning();
    const [owner] = await h.db.insert(s.users).values({ email: "owner-nq@example.com", role: "admin", bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never).returning();

    const rows: Record<NextOrderReason | "none" | "foreign", string> = {} as never;
    const make = async (tag: keyof typeof rows, orgId = org!.id, status: "pending" | "active" = "pending") => {
      const m = await seedOrder(h.db, status);
      await h.db.update(s.orders).set({ organizationId: orgId, fullName: `Next ${tag}` }).where(eq(s.orders.id, m.order.id));
      rows[tag] = m.order.id;
      return m.order.id;
    };

    const verifyId = await make("verify");
    const overdueId = await make("overdue");
    const missedId = await make("missed", org!.id, "active");
    const flaggedId = await make("flagged");
    const pendingId = await make("pending");
    const noneId = await make("none");
    const foreignId = await make("foreign", otherOrg!.id);

    await h.db.update(s.orders).set({ currentOwner: owner!.id }).where(eq(s.orders.id, missedId));

    const [pVerify] = await h.db.insert(s.payments).values({ orderId: verifyId, organizationId: org!.id, amount: "40.00", status: "pending_verification", createdAt: NOW - 1000 } as never).returning();
    await h.db.insert(s.payments).values({ orderId: overdueId, organizationId: org!.id, amount: "41.00", status: "awaiting_payment", createdAt: NOW - 4 * DAY_MS } as never);
    await h.db.insert(s.payments).values({ orderId: pendingId, organizationId: org!.id, amount: "42.00", status: "awaiting_payment", createdAt: NOW - 1000 } as never);
    await h.db.insert(s.deliveries).values({ orderId: missedId, organizationId: org!.id, deliveryDate: "2026-12-12", status: "scheduled", cutoffAt: NOW - DAY_MS, tiffinUnits: 1 } as never);
    await h.db.update(s.orders).set({ lookOutAt: NOW - 5000 }).where(eq(s.orders.id, flaggedId));
    await h.db.update(s.orders).set({ lookOutAt: NOW - 5000 }).where(eq(s.orders.id, foreignId));

    const scope = { visible: [org!.id] };
    expect(await orderQueueCount(h.db, scope, TODAY, NOW)).toBe(5);

    const first = await nextOrder(h.db, scope, TODAY, NOW);
    expect(first?.publicId).toBe(verifyId);
    expect(first).toMatchObject({ reason: "verify", paymentPublicId: pVerify!.id, amount: 40 });

    const rest = await upNextOrders(h.db, scope, TODAY, first!.publicId, 10, NOW);
    const walked = [first!, ...rest];
    expect(walked.map((r) => r.publicId)).toEqual([verifyId, overdueId, missedId, flaggedId, pendingId]);
    expect(walked.map((r) => r.reason)).toEqual(["verify", "overdue", "missed", "flagged", "pending"]);
    expect(walked.find((r) => r.publicId === missedId)).toMatchObject({ paymentPublicId: null, amount: null, signalAt: Date.UTC(2026, 11, 12) });
    expect(walked.map((r) => r.publicId)).not.toContain(noneId);
    expect(walked.map((r) => r.publicId)).not.toContain(foreignId);

    // Wrap-around from the last item back to the top without repeating afterPublicId.
    const wrapped = await upNextOrders(h.db, scope, TODAY, pendingId, 3, NOW);
    expect(wrapped.map((r) => r.publicId)).toEqual([verifyId, overdueId, missedId]);

    // hidePayments excludes verify/overdue/pending.
    const blind = { visible: [org!.id], hidePayments: true };
    expect(await orderQueueCount(h.db, blind, TODAY, NOW)).toBe(2);
    const blindFirst = await nextOrder(h.db, blind, TODAY, NOW);
    expect(blindFirst?.publicId).toBe(missedId);
    const blindRest = await upNextOrders(h.db, blind, TODAY, blindFirst!.publicId, 5, NOW);
    expect([blindFirst!, ...blindRest].map((r) => r.publicId)).toEqual([missedId, flaggedId]);

    // Condition filter (owner) + fail-closed empty scope.
    expect((await nextOrder(h.db, { visible: [org!.id], condition: condEq("owner", owner!.id) }, TODAY, NOW))?.publicId).toBe(missedId);
    expect(await orderQueueCount(h.db, { visible: [] }, TODAY, NOW)).toBe(0);
    expect(await nextOrder(h.db, { visible: [] }, TODAY, NOW)).toBeNull();
    expect(await upNextOrders(h.db, { visible: [] }, TODAY, verifyId, 5, NOW)).toEqual([]);
  });
});
