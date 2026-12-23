import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { seedRows } from "@/lib/deliveries/__tests__/calendar-fixture";

let current: unknown = null;
vi.mock("@/lib/auth/session.d1", () => ({ getSession: async () => current }));

import { ticketsService } from "./tickets.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
});
afterAll(async () => { bindDbForTests(null); await h.close(); });

const sessionFor = (userId: string, role: string, orgId: string | null) => ({ user: { id: userId, role, platformRole: null }, session: { activeOrganizationId: orgId } });
async function makeDefault(orgId: string) {
  await h.db.update(s.organization).set({ isDefaultLocation: false } as never);
  await h.db.update(s.organization).set({ isDefaultLocation: true } as never).where(eq(s.organization.id, orgId));
}
async function staffIn(orgId: string, role = "owner") {
  const id = (await seedRows(h.db, [{ date: "2030-03-01" }])).order.userId!;
  await h.db.update(s.users).set({ role: "member" } as never).where(eq(s.users.id, id));
  await h.db.insert(s.member).values({ organizationId: orgId, userId: id, role } as never);
  return id;
}
const input = { subject: "Cold food", category: "general" as const, subcategory: "something_else", body: "It arrived cold" };

describe("tickets facade", () => {
  it("lets a customer raise and read their own ticket, and keeps it from other customers and from signed-out callers", async () => {
    const a = await seedRows(h.db, [{ date: "2030-08-05" }]);
    const b = await seedRows(h.db, [{ date: "2030-08-05" }]);
    await makeDefault(a.org.id);
    current = sessionFor(a.order.userId!, "user", a.org.id);
    const t = await ticketsService.create(input);
    expect((await ticketsService.readAccessible(t.id)).subject).toBe("Cold food");
    expect(await ticketsService.listForCustomer(a.order.userId!)).toHaveLength(1);
    current = sessionFor(b.order.userId!, "user", b.org.id);
    await expect(ticketsService.readAccessible(t.id)).rejects.toThrow();
    await expect(ticketsService.reply(t.id, "me too")).rejects.toThrow();
    expect(await ticketsService.listForCustomer(a.order.userId!)).toEqual([]);
    current = null;
    await expect(ticketsService.readAccessible(t.id)).rejects.toThrow();
  });

  it("keeps the staff queue, assignment and priority to staff, and shows a client's tickets only to its staff", async () => {
    const a = await seedRows(h.db, [{ date: "2030-09-02" }]);
    const b = await seedRows(h.db, [{ date: "2030-09-02" }]);
    await makeDefault(a.org.id);
    const staffA = await staffIn(a.org.id);
    current = sessionFor(a.order.userId!, "user", a.org.id);
    const t = await ticketsService.create(input);
    const page = { page: { page: 0, size: 10 } };
    await expect(ticketsService.listQueuePage(undefined, undefined, page)).rejects.toThrow();
    await expect(ticketsService.setPriority(t.id, "high")).rejects.toThrow();
    await expect(ticketsService.assign(t.id, staffA)).rejects.toThrow();
    current = sessionFor(staffA, "member", a.org.id);
    const q = await ticketsService.listQueuePage(undefined, undefined, page);
    expect(q.items.map((r) => r.publicId)).toContain(t.id);
    await expect(ticketsService.assign(t.id, a.order.userId!)).rejects.toThrow();
    await expect(ticketsService.assign(t.id, (await staffIn(b.org.id)))).rejects.toThrow();
    await ticketsService.assign(t.id, staffA);
    expect((await ticketsService.readForStaff(t.id)).currentOwner).toBe(staffA);
    await ticketsService.setPriority(t.id, "high");
    expect((await ticketsService.readForStaff(t.id)).priority).toBe("high");
    expect(await ticketsService.listForCustomer(a.order.userId!)).toHaveLength(1);
    current = sessionFor(await staffIn(b.org.id), "member", b.org.id);
    await expect(ticketsService.readForStaff(t.id)).rejects.toThrow();
    expect(await ticketsService.listForCustomer(a.order.userId!)).toEqual([]);
  });
});
