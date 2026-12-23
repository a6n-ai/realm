import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { seedRows } from "@/lib/deliveries/__tests__/calendar-fixture";

let current: unknown = null;
vi.mock("@/lib/auth/session.d1", () => ({ getSession: async () => current }));

import { createHoliday, listHolidays, removeHoliday } from "./holidays.d1";
import { listPauseDays, pauseDays } from "./pause.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
});
afterAll(async () => { bindDbForTests(null); await h.close(); });

const sessionFor = (userId: string, role: string, orgId: string | null) => ({ user: { id: userId, role, platformRole: null }, session: { activeOrganizationId: orgId } });

async function staffIn(orgId: string, role = "admin") {
  const u = await seedRows(h.db, [{ date: "2030-03-01" }]);
  const id = u.order.userId!;
  await h.db.update(s.users).set({ role: "member" } as never).where(eq(s.users.id, id));
  await h.db.insert(s.member).values({ organizationId: orgId, userId: id, role } as never);
  return { id };
}

describe("holidays facade", () => {
  it("declares a holiday for the staff member's client and refuses customers and other clients' staff", async () => {
    const m = await seedRows(h.db, [{ date: "2030-03-04" }]);
    const staff = await staffIn(m.org.id);
    current = sessionFor(m.order.userId!, "user", m.org.id);
    await expect(createHoliday({ organizationId: m.org.id, date: "2030-03-04", name: "Snow", notify: false })).rejects.toThrow();
    const other = await seedRows(h.db, [{ date: "2030-03-05" }]);
    const stranger = await staffIn(other.org.id);
    current = sessionFor(stranger.id, "member", other.org.id);
    await expect(createHoliday({ organizationId: m.org.id, date: "2030-03-04", name: "Snow", notify: false })).rejects.toThrow();
    current = sessionFor(staff.id, "member", m.org.id);
    const out = await createHoliday({ organizationId: m.org.id, date: "2030-03-04", name: "Snow", notify: false });
    expect(out.created).toBe(true);
    if (out.created) expect(out.days).toBe(1);
    const mine = await listHolidays();
    expect(mine.some((r) => r.name === "Snow")).toBe(true);
    const removed = await removeHoliday((await h.db.select().from(s.holidays).where(eq(s.holidays.organizationId, m.org.id)))[0]!.id);
    expect(removed.removed).toBe(true);
  });
});

describe("pause facade", () => {
  it("lets a customer pause only their own plan's days and shows nothing of another customer's", async () => {
    const m = await seedRows(h.db, [{ date: "2030-04-02" }, { date: "2030-04-03" }]);
    const other = await seedRows(h.db, [{ date: "2030-04-02" }]);
    current = sessionFor(other.order.userId!, "user", other.org.id);
    await expect(pauseDays(m.order.id, ["2030-04-02"])).rejects.toThrow(/not found/i);
    await expect(listPauseDays(m.order.id)).rejects.toThrow(/not found/i);
    current = sessionFor(m.order.userId!, "user", m.org.id);
    const r = await pauseDays(m.order.id, ["2030-04-02"]);
    expect(r.paused).toEqual(["2030-04-02"]);
    expect((await listPauseDays(m.order.id)).map((d) => d.date)).toContain("2030-04-02");
  });

  it("refuses a signed-out caller", async () => {
    const m = await seedRows(h.db, [{ date: "2030-05-02" }]);
    current = null;
    await expect(pauseDays(m.order.id, ["2030-05-02"])).rejects.toThrow();
  });
});
