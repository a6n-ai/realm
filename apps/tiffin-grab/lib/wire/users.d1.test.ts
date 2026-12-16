import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { seedRows } from "@/lib/deliveries/__tests__/calendar-fixture";

let current: unknown = null;
vi.mock("@/lib/auth/session.d1", () => ({ getSession: async () => current }));

import { usersService } from "./users.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
});
afterAll(async () => { bindDbForTests(null); await h.close(); });

const sessionFor = (userId: string, role: string, orgId: string | null) => ({ user: { id: userId, role, platformRole: null }, session: { activeOrganizationId: orgId } });
async function staffIn(orgId: string) {
  const id = (await seedRows(h.db, [{ date: "2030-03-01" }])).order.userId!;
  await h.db.update(s.users).set({ role: "member" } as never).where(eq(s.users.id, id));
  await h.db.insert(s.member).values({ organizationId: orgId, userId: id, role: "owner" } as never);
  return id;
}

describe("users facade", () => {
  it("lets a person change only their own account, and reads another's as not found", async () => {
    const a = await seedRows(h.db, [{ date: "2030-08-05" }]);
    const b = await seedRows(h.db, [{ date: "2030-08-05" }]);
    current = sessionFor(a.order.userId!, "user", a.org.id);
    await usersService.updateProfile(a.order.userId!, { name: "Asha" });
    const mine = await usersService.read(a.order.userId!);
    expect(mine.name).toBe("Asha");
    expect("pinHash" in mine).toBe(false);
    expect(await usersService.hasPin(a.order.userId!)).toBe(false);
    await expect(usersService.read(b.order.userId!)).rejects.toThrow(/not found/i);
    await expect(usersService.updateProfile(b.order.userId!, { name: "Hacked" })).rejects.toThrow(/not found/i);
    await expect(usersService.verifyAccountPassword(b.order.userId!, "x")).rejects.toThrow(/not found/i);
    await expect(usersService.setStatus(b.order.userId!, "suspended")).rejects.toThrow();
    await expect(usersService.updateContact(b.order.userId!, { phone: "+14035550999" })).rejects.toThrow();
    current = null;
    await expect(usersService.read(a.order.userId!)).rejects.toThrow();
    expect((await h.db.select().from(s.users).where(eq(s.users.id, b.order.userId!)))[0]!.name).not.toBe("Hacked");
  });

  it("lets staff suspend a customer of their client but not one of another client", async () => {
    const a = await seedRows(h.db, [{ date: "2030-09-02" }]);
    const b = await seedRows(h.db, [{ date: "2030-09-02" }]);
    const staff = await staffIn(a.org.id);
    current = sessionFor(staff, "member", a.org.id);
    await usersService.setStatus(a.order.userId!, "suspended");
    expect((await h.db.select().from(s.users).where(eq(s.users.id, a.order.userId!)))[0]!.status).toBe("suspended");
    await expect(usersService.setStatus(b.order.userId!, "suspended")).rejects.toThrow();
    expect((await h.db.select().from(s.users).where(eq(s.users.id, b.order.userId!)))[0]!.status).not.toBe("suspended");
  });
});
