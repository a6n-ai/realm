import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";

let current: unknown = null;
vi.mock("@/lib/auth/session.d1", () => ({ getSession: async () => current }));

import { ordersService } from "./orders.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

const sessionFor = (userId: string, orgId: string | null) => ({ user: { id: userId, role: "member", platformRole: null }, session: { activeOrganizationId: orgId } });
const orderOf = async (id: string) => (await h.db.select().from(s.orders).where(eq(s.orders.id, id)))[0]!;

async function staffIn(orgId: string, role = "admin") {
  const staff = (await seedOrder(h.db)).user;
  await h.db.update(s.users).set({ role: "member" } as never).where(eq(s.users.id, staff.id));
  await h.db.insert(s.member).values({ organizationId: orgId, userId: staff.id, role } as never);
  return staff;
}

describe("ordersService on D1", () => {
  it("activates a waitlisted plan for staff of its client with the session and seams bound, and refuses a signed-out caller", async () => {
    const m = await seedOrder(h.db, "pending");
    await h.db.update(s.orders).set({ status: "waitlisted", startDate: "2030-01-07" }).where(eq(s.orders.id, m.order.id));
    current = null;
    await expect(ordersService.activate(m.order.id)).rejects.toThrow(/Sign in/);

    const staff = await staffIn(m.org.id);
    current = sessionFor(staff.id, m.org.id);
    await ordersService.activate(m.order.id);
    expect((await orderOf(m.order.id)).status).toBe("active");
    const rows = await h.db.select().from(s.deliveries).where(eq(s.deliveries.orderId, m.order.id));
    expect(rows.length).toBeGreaterThan(0);
  });

  it("does not let staff of another client reach the order", async () => {
    const m = await seedOrder(h.db, "pending");
    await h.db.update(s.orders).set({ status: "waitlisted", startDate: "2030-01-07" }).where(eq(s.orders.id, m.order.id));
    const other = await seedOrder(h.db, "active");
    const stranger = await staffIn(other.org.id);
    current = sessionFor(stranger.id, other.org.id);
    await expect(ordersService.activate(m.order.id)).rejects.toThrow("Order not found");
    expect((await orderOf(m.order.id)).status).toBe("waitlisted");
  });

  it("starts a card-paid order the payment could not start: dates, overlap rule and deliveries come from D1", async () => {
    const m = await seedOrder(h.db, "pending");
    await h.db.update(s.orders).set({ startDate: "2030-01-07" }).where(eq(s.orders.id, m.order.id));
    await h.db.insert(s.payments).values({ orderId: m.order.id, organizationId: m.org.id, method: "stripe", status: "paid", amount: "30.00" } as never);
    const staff = await staffIn(m.org.id);
    current = sessionFor(staff.id, m.org.id);
    await ordersService.activate(m.order.id);
    const order = await orderOf(m.order.id);
    expect(order.status).toBe("active");
    expect(order.startDate >= "2030-01-07").toBe(true);
    const rows = await h.db.select().from(s.deliveries).where(eq(s.deliveries.orderId, m.order.id));
    expect(rows.length).toBeGreaterThan(0);
    const acts = await h.db.select().from(s.orderActivities).where(eq(s.orderActivities.orderId, m.order.id));
    expect(acts.filter((a) => a.type === "activated")).toHaveLength(1);
  });

  it("cancels a visible order", async () => {
    const m = await seedOrder(h.db, "active");
    const staff = await staffIn(m.org.id);
    current = sessionFor(staff.id, m.org.id);
    await ordersService.cancel(m.order.id);
    expect((await orderOf(m.order.id)).status).toBe("cancelled");
  });

  it("reassigns to active staff of the same client only", async () => {
    const m = await seedOrder(h.db, "active");
    const admin = await staffIn(m.org.id);
    const colleague = await staffIn(m.org.id, "member");
    current = sessionFor(admin.id, m.org.id);
    await ordersService.reassign(m.order.id, colleague.id);
    expect((await orderOf(m.order.id)).currentOwner).toBe(colleague.id);

    const outsider = (await seedOrder(h.db, "active")).user;
    await expect(ordersService.reassign(m.order.id, outsider.id)).rejects.toThrow(/Unknown or ineligible owner/);
  });
});
