import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { seedRows } from "@/lib/deliveries/__tests__/calendar-fixture";

let current: unknown = null;
vi.mock("@/lib/auth/session.d1", () => ({ getSession: async () => current }));

import { createCutoffChange, cutoffChangesPageData, getAppSettings, saveGeneralSettings, setCategoryCutoff } from "./settings.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
});
afterAll(async () => { bindDbForTests(null); await h.close(); });

const sessionFor = (userId: string, role: string, orgId: string | null) => ({ user: { id: userId, role, platformRole: null }, session: { activeOrganizationId: orgId } });
async function staffIn(orgId: string, role = "owner") {
  const id = (await seedRows(h.db, [{ date: "2030-03-01" }])).order.userId!;
  await h.db.update(s.users).set({ role: "member" } as never).where(eq(s.users.id, id));
  await h.db.insert(s.member).values({ organizationId: orgId, userId: id, role } as never);
  return id;
}

describe("settings facade", () => {
  it("keeps every change to settings and cutoffs to staff with settings:write, and leaves reading open", async () => {
    const a = await seedRows(h.db, [{ date: "2030-08-05" }]);
    const staff = await staffIn(a.org.id);
    const change = { fromDate: "2031-02-03", untilDate: "2031-02-04", hour: 10, notify: false };
    for (const who of [sessionFor(a.order.userId!, "user", a.org.id), null]) {
      current = who;
      await expect(saveGeneralSettings({ maxDiscountPct: 50 })).rejects.toThrow();
      await expect(createCutoffChange(change)).rejects.toThrow();
      await expect(setCategoryCutoff({ key: "x", weekday: null, hour: null })).rejects.toThrow();
      await expect(cutoffChangesPageData()).rejects.toThrow();
    }
    expect((await getAppSettings()).timezone).toBeTruthy();
    current = sessionFor(staff, "member", a.org.id);
    await saveGeneralSettings({ maxDiscountPct: 40 });
    expect((await getAppSettings()).maxDiscountPct).toBe(40);
    const made = await createCutoffChange(change);
    const page = await cutoffChangesPageData();
    expect(page.changes.map((c) => c.publicId)).toContain(made.publicId);
  });
});
