import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { STAFF_ACCOUNT_MESSAGE } from "../customer-messages";
import { matchCustomerAccounts, provisionCustomerByEmail, provisionCustomerByPhone } from "../customers.d1";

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
});
