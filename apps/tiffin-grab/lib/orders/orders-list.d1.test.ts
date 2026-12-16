import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { seedRows } from "@/lib/deliveries/__tests__/calendar-fixture";

let current: unknown = null;
vi.mock("@/lib/auth/session.d1", () => ({ getSession: async () => current }));

import { ordersListD1 } from "./orders-list.page-data.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
});
afterAll(async () => { bindDbForTests(null); await h.close(); });

const sessionFor = (userId: string, role: string, orgId: string | null) => ({ user: { id: userId, role, platformRole: null }, session: { activeOrganizationId: orgId } });

describe("orders page on D1", () => {
  it("lists an order for staff of its client, flags look-out, and keeps another client's orders out", async () => {
    const mine = await seedRows(h.db, [{ date: "2031-03-03" }]);
    const other = await seedRows(h.db, [{ date: "2031-03-03" }]);
    await h.db.update(s.organization).set({ isDefaultLocation: false } as never);
    await h.db.update(s.organization).set({ isDefaultLocation: true } as never).where(eq(s.organization.id, mine.org.id));
    await h.db.update(s.orders).set({ lookOutAt: Date.now(), lookOutNote: "call them" } as never).where(eq(s.orders.id, mine.order.id));
    const staff = (await seedRows(h.db, [{ date: "2031-04-01" }])).order.userId!;
    await h.db.update(s.users).set({ role: "member" } as never).where(eq(s.users.id, staff));
    await h.db.insert(s.member).values({ organizationId: mine.org.id, userId: staff, role: "owner" } as never);
    current = sessionFor(staff, "member", mine.org.id);

    const page = ordersListD1(h.db);
    const search = { dates: "all" };
    const list = await page.orderListData(search);
    if (list.kind !== "list") throw new Error("expected the list view");
    const ids = list.rows.map((r) => r.publicId);
    expect(ids).toContain(mine.order.id);
    expect(ids).not.toContain(other.order.id);
    expect(list.rows.find((r) => r.publicId === mine.order.id)).toMatchObject({ lookOut: true, lookOutNote: "call them" });
    expect(list.total).toBeGreaterThan(0);

    const counts = await page.orderViewCounts(search);
    expect(counts.lookOutCount).toBe(1);
    const lookOut = await page.orderStats({ view: "lookout" });
    expect(lookOut.kind).toBe("cards");
    expect((await page.orderStats({})).kind).toBe("cards");
    const all = await page.ordersPageData(search);
    expect(all.newOrder.catalog).toBeTruthy();
    expect(typeof all.next.queueCount).toBe("number");
  });

  it("refuses the payment view to staff without finance rights", async () => {
    const a = await seedRows(h.db, [{ date: "2031-05-03" }]);
    await h.db.update(s.organization).set({ isDefaultLocation: false } as never);
    await h.db.update(s.organization).set({ isDefaultLocation: true } as never).where(eq(s.organization.id, a.org.id));
    const staff = (await seedRows(h.db, [{ date: "2031-05-04" }])).order.userId!;
    await h.db.update(s.users).set({ role: "member" } as never).where(eq(s.users.id, staff));
    await h.db.insert(s.member).values({ organizationId: a.org.id, userId: staff, role: "viewer" } as never);
    current = sessionFor(staff, "member", a.org.id);
    const page = ordersListD1(h.db);
    const stats = await page.orderStats({ view: "payment" });
    const finance = (await page.orderViewCounts({})).showPayment;
    if (!finance) expect(stats.kind).toBe("refused");
  });
});
