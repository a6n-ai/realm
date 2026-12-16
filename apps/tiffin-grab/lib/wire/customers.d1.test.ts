import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { seedRows } from "@/lib/deliveries/__tests__/calendar-fixture";

let current: unknown = null;
vi.mock("@/lib/auth/session.d1", () => ({ getSession: async () => current }));

import { createCustomer, getCustomerDashboard, getCustomerProfile, listCustomersPage, searchCustomers } from "./customers.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
});
afterAll(async () => { bindDbForTests(null); await h.close(); });

const sessionFor = (userId: string, role: string, orgId: string | null) => ({ user: { id: userId, role, platformRole: null }, session: { activeOrganizationId: orgId } });

// Customers belong to the default client: staff outside it are refused, so each scenario names the client it runs in.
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

describe("customers facade", () => {
  it("refuses customers and signed-out callers, and keeps one client's customers from another client's staff", async () => {
    const a = await seedRows(h.db, [{ date: "2030-08-05" }]);
    const b = await seedRows(h.db, [{ date: "2030-08-05" }]);
    await makeDefault(a.org.id);
    const staffA = await staffIn(a.org.id);
    const aCustomer = a.order.userId!;
    const bCustomer = b.order.userId!;
    await h.db.update(s.users).set({ name: "Zebra Anna" }).where(eq(s.users.id, aCustomer));
    await h.db.update(s.users).set({ name: "Zebra Bert" }).where(eq(s.users.id, bCustomer));

    for (const who of [sessionFor(aCustomer, "user", a.org.id), null]) {
      current = who;
      await expect(searchCustomers("Zebra")).rejects.toThrow();
      await expect(listCustomersPage(undefined, { page: 0, size: 10 } as never)).rejects.toThrow();
      await expect(createCustomer({ fullName: "X", phone: "+14035550333", email: "x@example.com" })).rejects.toThrow();
    }

    current = sessionFor(staffA, "member", a.org.id);
    const found = await searchCustomers("Zebra");
    expect(found.map((r) => r.fullName ?? (r as { name?: string }).name)).toEqual(expect.arrayContaining(["Zebra Anna"]));
    expect(JSON.stringify(found)).not.toContain("Zebra Bert");
    await expect(getCustomerProfile(bCustomer)).rejects.toThrow(/not found/i);
    current = sessionFor(await staffIn(b.org.id), "member", b.org.id);
    await expect(searchCustomers("Zebra")).rejects.toThrow();
    current = sessionFor(staffA, "member", a.org.id);
    expect((await getCustomerProfile(aCustomer)).publicId).toBe(aCustomer);
  });

  it("lets staff create a customer once by phone", async () => {
    const a = await seedRows(h.db, [{ date: "2030-09-02" }]);
    await makeDefault(a.org.id);
    current = sessionFor(await staffIn(a.org.id), "member", a.org.id);
    const one = await createCustomer({ fullName: "New Person", phone: "+14035550444", email: "newp@example.com" });
    const two = await createCustomer({ fullName: "New Person", phone: "+14035550444", email: "newp@example.com" });
    expect(two.publicId).toBe(one.publicId);
  });

  it("shows a customer their own dashboard but not another customer's", async () => {
    const a = await seedRows(h.db, [{ date: "2030-10-07" }]);
    const b = await seedRows(h.db, [{ date: "2030-10-07" }]);
    current = sessionFor(a.order.userId!, "user", a.org.id);
    expect((await getCustomerDashboard(a.order.userId!)).name ?? "").toBeDefined();
    await expect(getCustomerDashboard(b.order.userId!)).rejects.toThrow();
  });
});
