import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { seedRows } from "@/lib/deliveries/__tests__/calendar-fixture";

let current: unknown = null;
vi.mock("@/lib/auth/session.d1", () => ({ getSession: async () => current }));

import { overviewD1 } from "./overview.page-data.d1";
import { getTodayCountsD1, getTodayQueueD1 } from "@/lib/today/today.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
});
afterAll(async () => { bindDbForTests(null); await h.close(); });

const sessionFor = (userId: string, email: string, orgId: string | null, platformRole: string | null = null) => ({ user: { id: userId, email, role: "member", platformRole }, session: { activeOrganizationId: orgId } });

async function staffOf(orgId: string, role: string) {
  const id = (await seedRows(h.db, [{ date: "2031-06-01" }])).order.userId!;
  await h.db.update(s.users).set({ role: "member", email: `${id}@example.com`, name: "Priya Shah" } as never).where(eq(s.users.id, id));
  await h.db.insert(s.member).values({ organizationId: orgId, userId: id, role } as never);
  return id;
}

describe("overview on D1", () => {
  it("builds every section for staff of the only client, from a flagged order and a payment to verify", async () => {
    const a = await seedRows(h.db, [{ date: "2031-06-03" }]);
    await h.db.update(s.organization).set({ isDefaultLocation: false } as never);
    await h.db.update(s.organization).set({ isDefaultLocation: true } as never).where(eq(s.organization.id, a.org.id));
    await h.db.update(s.orders).set({ lookOutAt: Date.now(), lookOutNote: "call" } as never).where(eq(s.orders.id, a.order.id));
    const staff = await staffOf(a.org.id, "owner");
    // Day deliveries and the route are not scoped by client, so only staff who see every client get them.
    const session = sessionFor(staff, `${staff}@example.com`, a.org.id, "super_admin");
    current = session;

    const page = await overviewD1(h.db, false).overviewPageData(session as never, {});
    if (page.state !== "ok") throw new Error(`state ${page.state}`);
    expect(page.title).toBe("Hi Priya");
    for (const key of ["glance", "action", "service", "menus", "queue", "route", "lanes", "kitchen"] as const) expect(page.sections[key], key).toBeDefined();
    const glance = await page.sections.glance!;
    expect(glance.tiffinsToday).toEqual(expect.any(Number));
    const route = await page.sections.route!;
    expect(route).toBeNull();
    const queue = await page.sections.queue!;
    expect(queue.pills.map((p) => p.kind)).toContain("lookout");
    expect(queue.pills.find((p) => p.kind === "lookout")?.count).toBe(1);
    const action = await page.sections.action!;
    expect(action?.lines.length).toBeGreaterThan(0);
    expect((await page.sections.kitchen!).dates).toHaveLength(7);
  });

  it("says no client for staff with none, and counts nothing for them", async () => {
    const orphan = (await seedRows(h.db, [{ date: "2031-07-01" }])).order.userId!;
    const session = sessionFor(orphan, "orphan@example.com", null);
    current = session;
    const page = await overviewD1(h.db, false).overviewPageData(session as never, {});
    expect(page.state).toBe("no-client");
    expect((await getTodayCountsD1(h.db, [], "2031-07-01")).byKind.payment).toBe(0);
    expect((await getTodayQueueD1(h.db, [], Date.now())).items).toEqual([]);
  });
});
