import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { STAFF_ACCOUNT_MESSAGE } from "../customer-messages";
import {
  addressTimeline,
  getCustomerDashboard,
  getCustomerInquiries,
  getCustomerOrders,
  getCustomerPayments,
  getCustomerProfile,
  getCustomerSpend,
  inquiryTimeline,
  listCustomersPage,
  matchCustomerAccounts,
  planAddressTimeline,
  provisionCustomerByEmail,
  provisionCustomerByPhone,
  upcomingAddressChanges,
  walletTimeline,
} from "../customers.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

const tag = () => Math.random().toString(36).slice(2, 10);
const contact = (k = tag()) => ({ fullName: "Asha", phone: `+1403${Math.floor(1000000 + Math.random() * 8999999)}`, email: `a${k}@example.com`, addressLine: "1 Main", city: "Calgary", postalCode: "T2T 2T2" });

describe("customer accounts on D1", () => {
  it("provisions once, returns the same account for the same phone, and keeps the first known address", async () => {
    const c = contact();
    const id = await provisionCustomerByPhone(h.db, c, null);
    expect(await provisionCustomerByPhone(h.db, { ...c, addressLine: "elsewhere" }, null)).toBe(id);
    expect((await h.db.select().from(s.users).where(eq(s.users.id, id)))[0]).toMatchObject({ role: "user", name: "Asha", addressLine: "1 Main" });
  });

  it("five checkouts for one phone at once make one customer", async () => {
    const c = contact();
    const ids = await Promise.all(Array.from({ length: 5 }, () => provisionCustomerByPhone(h.db, c, null)));
    expect(new Set(ids).size).toBe(1);
    expect((await h.db.select().from(s.users).where(eq(s.users.phone, c.phone)))).toHaveLength(1);
  });

  it("an email on another account is refused; a staff phone or email never becomes a customer", async () => {
    const a = contact();
    await provisionCustomerByPhone(h.db, a, null);
    await expect(provisionCustomerByPhone(h.db, { ...contact(), email: a.email }, null)).rejects.toThrow(/already in use/);
    const staff = contact();
    await h.db.insert(s.users).values({ phone: staff.phone, email: staff.email, role: "admin" } as never);
    await expect(provisionCustomerByPhone(h.db, staff, null)).rejects.toThrow(STAFF_ACCOUNT_MESSAGE);
    await expect(provisionCustomerByPhone(h.db, { ...contact(), email: staff.email }, null)).rejects.toThrow(STAFF_ACCOUNT_MESSAGE);
    await expect(provisionCustomerByPhone(h.db, { ...contact(), email: "not-an-email" }, null)).rejects.toThrow(/email/i);
  });

  it("matches the customer a phone and an email point at, two when they differ, never staff", async () => {
    const a = contact(), b = contact();
    const ia = await provisionCustomerByPhone(h.db, a, null);
    const ib = await provisionCustomerByPhone(h.db, b, null);
    expect(await matchCustomerAccounts(h.db, a.phone, a.email)).toEqual([ia]);
    expect((await matchCustomerAccounts(h.db, a.phone, b.email)).toSorted()).toEqual([ia, ib].toSorted());
    const staff = contact();
    await h.db.insert(s.users).values({ phone: staff.phone, email: staff.email, role: "admin" } as never);
    expect(await matchCustomerAccounts(h.db, staff.phone, staff.email)).toEqual([]);
  });

  it("the email step creates an unverified customer once", async () => {
    const email = `e${tag()}@example.com`;
    expect(await provisionCustomerByEmail(h.db, { fullName: "Ravi", email })).toBe(true);
    expect(await provisionCustomerByEmail(h.db, { fullName: "Ravi", email })).toBe(false);
  });

  it("listCustomersPage scopes customers and order/payment aggregates to visible orgs and converts cents to dollars", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "cancelled");
    await h.db.update(s.users).set({ name: "Visible Cust" }).where(eq(s.users.id, a.user.id));
    await h.db.update(s.users).set({ name: "Hidden Cust" }).where(eq(s.users.id, b.user.id));
    await h.db.insert(s.payments).values({ orderId: a.order.id, status: "paid", method: "stripe", amount: "123.45" } as never);
    await h.db.insert(s.payments).values({ orderId: b.order.id, status: "paid", method: "stripe", amount: "99.00" } as never);

    expect(await listCustomersPage(h.db, [], undefined, { page: 0, size: 25 })).toEqual({ items: [], page: 0, size: 25, total: 0 });

    const page = await listCustomersPage(h.db, [a.org.id], undefined, { page: 0, size: 25 }, { column: "name", dir: "asc" }, { activePlan: "yes" }, { withPayments: true });
    expect(page.items.map((r) => r.publicId)).toContain(a.user.id);
    expect(page.items.map((r) => r.publicId)).not.toContain(b.user.id);
    const row = page.items.find((r) => r.publicId === a.user.id)!;
    expect(row.totalPaid).toBe("123.45");
    expect(row.latestStatus).toBe("active");

    const noPay = await listCustomersPage(h.db, [a.org.id], undefined, { page: 0, size: 25 }, { column: "paid", dir: "desc" }, undefined, { withPayments: false });
    expect(noPay.items.find((r) => r.publicId === a.user.id)!.totalPaid).toBeNull();
  });

  it("customer 360 and customer dashboard reads respect visible scope and return exact totals", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    await h.db.insert(s.payments).values({ orderId: a.order.id, status: "paid", method: "etransfer", amount: "200.00" } as never);
    await h.db.insert(s.ledgerEntries).values({ userId: a.user.id, orderId: a.order.id, direction: "credit", type: "payment", amount: "200.00", organizationId: a.org.id } as never);
    const [src] = await h.db.insert(s.leadSources).values({ key: `web_${tag()}`, label: "Website" } as never).returning();
    await h.db.insert(s.inquiries).values({ fullName: "Asha", sourceId: src!.id, customerId: a.user.id, organizationId: a.org.id } as never);
    await h.db.insert(s.walletLedger).values({ userId: a.user.id, orderId: a.order.id, direction: "credit", sourceType: "order", sourceId: `ord:${a.order.id}`, coins: 25 } as never);

    await expect(getCustomerProfile(h.db, [a.org.id], b.user.id)).rejects.toThrow("Customer not found");
    expect((await getCustomerProfile(h.db, [a.org.id], a.user.id)).publicId).toBe(a.user.id);
    expect((await getCustomerOrders(h.db, [a.org.id], a.user.id, { withPayments: true }))[0]).toMatchObject({ paid: 200, due: 0 });
    expect(await getCustomerOrders(h.db, [b.org.id], a.user.id, { withPayments: true })).toEqual([]);
    expect((await getCustomerPayments(h.db, [a.org.id], a.user.id)).payment.totalPaid).toBe(200);
    expect((await getCustomerSpend(h.db, [a.org.id], a.user.id)).lifetimeSpend).toBe(200);
    const inqs = await getCustomerInquiries(h.db, [a.org.id], a.user.id);
    expect(inquiryTimeline(inqs)).toHaveLength(1);
    expect(await walletTimeline(h.db, [a.org.id], a.user.id)).toHaveLength(1);
    expect(await walletTimeline(h.db, [b.org.id], a.user.id)).toEqual([]);
    expect(await addressTimeline(h.db, [a.org.id], a.user.id)).toEqual([]);
    expect(await upcomingAddressChanges(h.db, [a.org.id], a.user.id, "2026-01-01")).toEqual([]);
    expect(await planAddressTimeline(h.db, [a.org.id], a.user.id, [{ id: a.order.id, publicId: a.order.id, deploymentId: a.order.deploymentId }])).toEqual([]);
    expect(await getCustomerDashboard(h.db, a.user.id)).toMatchObject({ ordersCount: 1, activeCount: 1, totalSpent: "200.00" });
  });
});
