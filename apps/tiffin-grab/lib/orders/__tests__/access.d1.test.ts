import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as s from "@/db/d1/schema";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import { assertCanManageDelivery, assertCanManageOrder, assertOrderUnlocked, callerIsStaff, type Caller } from "../access.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

const staff = (org: string, over: Partial<NonNullable<Caller["staff"]>> = {}) => ({ visible: [org], defaultOrgId: org, canWrite: false, ...over });

describe("access.d1", () => {
  it("lets the owner and the client's staff in, and reads anyone else's order as missing", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    const [day] = await h.db.insert(s.deliveries).values({ orderId: a.order.id, organizationId: a.org.id, deliveryDate: "2026-12-21", status: "scheduled", cutoffAt: 1 } as never).returning();

    await assertCanManageOrder(h.db, a.order.id, { userId: a.user.id, staff: null });
    await assertCanManageDelivery(h.db, day!.id, { userId: a.user.id, staff: null });
    await expect(assertCanManageOrder(h.db, a.order.id, { userId: b.user.id, staff: null })).rejects.toThrow("Subscription not found");
    await expect(assertCanManageDelivery(h.db, day!.id, { userId: null, staff: null })).rejects.toThrow("Delivery not found");
    await assertCanManageOrder(h.db, a.order.id, { userId: null, staff: staff(a.org.id) });
    await expect(assertCanManageOrder(h.db, a.order.id, { userId: null, staff: staff(b.org.id) })).rejects.toThrow("Subscription not found");

    // Visible but not the staff member's own client: view only, unless order:write.
    const other = staff(b.org.id, { visible: [a.org.id, b.org.id] });
    expect(await callerIsStaff(h.db, { delivery: day!.id }, other)).toBe(false);
    expect(await callerIsStaff(h.db, { delivery: day!.id }, { ...other, canWrite: true })).toBe(true);
    expect(await callerIsStaff(h.db, { order: a.order.id }, staff(a.org.id, { visible: [] }))).toBe(false);
  });

  it("locks a customer's plan while its payment is unconfirmed, but not for staff", async () => {
    const a = await seedOrder(h.db, "pending");
    await assertOrderUnlocked(h.db, a.order.id, null);
    await h.db.insert(s.payments).values({ orderId: a.order.id, status: "pending_verification", method: "etransfer", amount: "10.00" } as never);
    await expect(assertOrderUnlocked(h.db, a.order.id, null)).rejects.toThrow("confirm your payment");
    await assertOrderUnlocked(h.db, a.order.id, staff(a.org.id));
  });
});
