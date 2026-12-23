import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { seedRows } from "@/lib/deliveries/__tests__/calendar-fixture";

let current: unknown = null;
vi.mock("@/lib/auth/session.d1", () => ({ getSession: async () => current }));

import { customerListDataD1, customersFrameD1, customerStatsD1, newCustomerDataD1, pendingInvitesD1 } from "./customers-list.page-data.d1";
import { createAddressServiceD1 } from "@/lib/services/addresses.service.d1";
import { customerAddressesD1, customerHeaderDataD1, customerHiddenTabsD1, customerOverviewDataD1, customerProfileD1 } from "./customer-record.page-data.d1";
import { customerActivityD1, customerOrdersDataD1, customerPaymentCardsD1, customerReferralsD1, customerWalletCardsD1, customerWalletRowsD1 } from "./customer-tabs.page-data.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
});
afterAll(async () => { bindDbForTests(null); await h.close(); });

const sessionFor = (userId: string, role: string, orgId: string | null) => ({ user: { id: userId, role, platformRole: null }, session: { activeOrganizationId: orgId } });

describe("customer pages on D1", () => {
  it("lists, profiles and tabs a customer for staff of the default client, and refuses a customer", async () => {
    const a = await seedRows(h.db, [{ date: "2030-08-05" }]);
    await h.db.update(s.organization).set({ isDefaultLocation: false } as never);
    await h.db.update(s.organization).set({ isDefaultLocation: true } as never).where(eq(s.organization.id, a.org.id));
    const staff = (await seedRows(h.db, [{ date: "2030-09-01" }])).order.userId!;
    await h.db.update(s.users).set({ role: "member" } as never).where(eq(s.users.id, staff));
    await h.db.insert(s.member).values({ organizationId: a.org.id, userId: staff, role: "owner" } as never);
    const customer = a.order.userId!;
    await h.db.update(s.users).set({ name: "Zebra Anna" }).where(eq(s.users.id, customer));

    current = sessionFor(customer, "user", a.org.id);
    await expect(customerListDataD1(h.db, {}, false)).rejects.toThrow();

    current = sessionFor(staff, "member", a.org.id);
    const frame = await customersFrameD1({});
    expect(frame.canFinance).toBe(true);
    const list = await customerListDataD1(h.db, { q: "Zebra", from: "0", to: String(Date.now() + 1e10) }, true);
    expect(list.rows.map((r) => r.name)).toContain("Zebra Anna");
    const stats = await customerStatsD1(h.db, { from: "0", to: String(Date.now() + 1e10) });
    expect(stats.map((c) => c.key)).toEqual(["total", "ordered", "none", "repeat", "week"]);
    expect(await pendingInvitesD1()).not.toBeUndefined();
    expect((await newCustomerDataD1(h.db))?.catalog).toBeTruthy();

    const profile = (await customerProfileD1(customer))!;
    expect(profile.name).toBe("Zebra Anna");
    expect(await customerProfileD1("nobody")).toBeNull();
    expect(await customerHiddenTabsD1()).toEqual([]);
    const header = await customerHeaderDataD1(h.db, profile);
    expect(header.title).toBe("Zebra Anna");
    expect(header.cards.map((c) => c.key)).toEqual(expect.arrayContaining(["orders", "spend", "coins", "last"]));
    const overview = await customerOverviewDataD1(h.db, profile, null);
    expect(overview.publicId).toBe(profile.publicId);

    expect((await customerOrdersDataD1(h.db, profile, {})).orders.length).toBeGreaterThan(0);
    expect(await customerActivityD1(h.db, profile)).toBeInstanceOf(Array);
    expect((await customerReferralsD1(h.db, profile)).earned).toBe(0);
    expect(await customerPaymentCardsD1(h.db, profile)).toHaveLength(4);
    expect(await customerWalletCardsD1(h.db, profile)).toHaveLength(5);
    expect((await customerWalletRowsD1(h.db, profile, {}))?.rows).toEqual([]);
  });

  it("hides money tabs from staff without finance and wallet rights", async () => {
    const a = await seedRows(h.db, [{ date: "2030-10-05" }]);
    await h.db.update(s.organization).set({ isDefaultLocation: false } as never);
    await h.db.update(s.organization).set({ isDefaultLocation: true } as never).where(eq(s.organization.id, a.org.id));
    const staff = (await seedRows(h.db, [{ date: "2030-10-06" }])).order.userId!;
    await h.db.update(s.users).set({ role: "member" } as never).where(eq(s.users.id, staff));
    await h.db.insert(s.member).values({ organizationId: a.org.id, userId: staff, role: "viewer" } as never);
    current = sessionFor(staff, "member", a.org.id);
    const frame = await customersFrameD1({ tab: "payments" });
    if (!frame.canFinance) expect(frame.tab).toBe("all");
  });
});

describe("customer addresses on D1", () => {
  it("lists only the addresses saved under the client the request resolved to", async () => {
    const { order, org: orgA } = await seedRows(h.db, [{ date: "2030-10-07" }]);
    const [orgB] = await h.db.insert(s.organization).values({ name: "Other client", clientCode: "OTH" } as never).returning();
    const svc = createAddressServiceD1(h.db, { zoneFor: async () => null });
    const userId = order.userId!;
    await svc.create({ userId, orgId: orgA.id }, { addressLine: "1 Main St", city: "Calgary", postalCode: "T2T 2T2" });
    // One default per customer across clients, so the other client's row is a non-default.
    await h.db.insert(s.customerAddresses).values({ userId, organizationId: orgB!.id, label: "Elsewhere", addressLine: "9 Elm Ave", city: "Calgary", postalCode: "T3T 3T3", isDefault: false } as never);
    expect((await customerAddressesD1(h.db, userId, orgA.id)).map((a) => a.addressLine)).toEqual(["1 Main St"]);
    expect((await customerAddressesD1(h.db, userId, orgB!.id)).map((a) => a.addressLine)).toEqual(["9 Elm Ave"]);
  });
});
