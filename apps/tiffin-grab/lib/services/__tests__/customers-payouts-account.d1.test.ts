import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { deleteMyAccount, updateMyContact, updateMyPreferences } from "@/lib/account/actions.d1";
import { countPendingInvites, createCustomer, customerInviteUrl, findExistingByContact, invitePendingCustomers, searchCustomers, sendAccountSetupEmail, sendCustomerInvite, type CustomerDeps } from "../customers.d1";
import { listOrderCities, listPayoutCandidates } from "../customer-payouts.service.d1";
import { setOwnPassword, type UserDeps } from "../users.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

const sent: string[] = [];
const cdeps: CustomerDeps = {
  phoneCountry: async () => "CA",
  sendVerificationEmail: async (e) => { sent.push(`verify:${e}`); },
  sendInviteLink: async (e) => { sent.push(`invite:${e}`); },
  inviteUrl: async (e) => `https://x/${e}`,
  origin: () => "https://app",
};
const udeps: UserDeps = { hashPassword: async (p) => `h:${p}`, verifyPassword: async (p, hash) => hash === `h:${p}`, phoneCountry: async () => "CA" };
const user = async (id: string) => (await h.db.select().from(s.users).where(eq(s.users.id, id)))[0]!;

describe("customers", () => {
  it("creates once by phone, finds and searches only visible or untied customers, and never mints for staff", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    await h.db.update(s.users).set({ name: "Zed Visible", phone: "+14035550111" }).where(eq(s.users.id, a.user.id));
    await h.db.update(s.users).set({ name: "Zed Hidden", phone: "+14035550222" }).where(eq(s.users.id, b.user.id));
    expect(await searchCustomers(h.db, [a.org.id], "zed")).toEqual([expect.objectContaining({ publicId: a.user.id })]);
    expect(await searchCustomers(h.db, [], "zed")).toEqual([]);
    expect(await searchCustomers(h.db, [a.org.id], "z")).toEqual([]);
    expect(await findExistingByContact(h.db, [a.org.id], "+14035550222")).toBeNull();
    expect(await findExistingByContact(h.db, [a.org.id], "+14035550111")).toEqual({ publicId: a.user.id, fullName: "Zed Visible" });

    const made = await createCustomer(h.db, cdeps, null, [a.org.id], { fullName: "New Person", phone: "403 555 0333", email: `new-${a.org.id.toLowerCase()}@example.com` });
    expect((await createCustomer(h.db, cdeps, null, [a.org.id], { fullName: "New Person", phone: "403 555 0333", email: `new-${a.org.id.toLowerCase()}@example.com` })).publicId).toBe(made.publicId);
    // A phone held by someone tied to another client is refused without saying who.
    const other = await seedOrder(h.db, "active");
    await h.db.update(s.users).set({ phone: "+14035550777" } as never).where(eq(s.users.id, other.user.id));
    await expect(createCustomer(h.db, cdeps, null, [a.org.id], { fullName: "Dup", phone: "403 555 0777", email: "dup-x@example.com" })).rejects.toThrow("That phone is already in use");
    expect((await searchCustomers(h.db, [a.org.id], "new person")).map((r) => r.publicId)).toEqual([made.publicId]);

    await h.db.update(s.users).set({ role: "admin" }).where(eq(s.users.id, a.user.id));
    await h.db.insert(s.member).values({ organizationId: a.org.id, userId: a.user.id, role: "admin" } as never);
    await expect(sendCustomerInvite(h.db, cdeps, [a.org.id], a.user.email!)).rejects.toThrow(/staff account/);
    await expect(customerInviteUrl(h.db, cdeps, [a.org.id], b.user.email!)).rejects.toThrow("Customer not found");
    expect(await customerInviteUrl(h.db, cdeps, "all", b.user.email!)).toBe(`https://x/${b.user.email}`);
    await expect(sendAccountSetupEmail(h.db, cdeps, [a.org.id], b.user.email!)).rejects.toThrow("Customer not found");
  });

  it("invites each pending customer once, in the caller's scope", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    sent.length = 0;
    const before = await countPendingInvites(h.db, cdeps, [a.org.id]);
    expect(before).toBeGreaterThanOrEqual(1);
    await h.db.insert(s.relayOutbox).values({ event: "customer_invitation", recipientEmail: b.user.email!, status: "sent", recipientId: b.user.id, stream: "transactional", payload: {} } as never).catch(() => {});
    const res = await invitePendingCustomers(h.db, { ...cdeps, suppressed: async (e) => new Set(e.filter((x) => x === a.user.email).map((x) => x.toLowerCase())) }, [a.org.id, b.org.id]);
    expect(res.failed).toBe(0);
    expect(sent).not.toContain(`invite:${a.user.email}`);
  });
});

describe("payout review", () => {
  it("lists customers from visible organizations only, with revenue in dollars", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    await h.db.insert(s.ledgerEntries).values({ userId: a.user.id, orderId: a.order.id, direction: "credit", type: "payment", amount: "50.25", organizationId: a.org.id } as never);
    const mine = await listPayoutCandidates(h.db, [a.org.id], { accountPublicId: a.user.id });
    expect(mine.rows).toEqual([expect.objectContaining({ publicId: a.user.id, revenue: "50.25", firstOrderDate: a.order.startDate })]);
    expect((await listPayoutCandidates(h.db, [a.org.id], { accountPublicId: b.user.id })).rows).toEqual([]);
    expect((await listPayoutCandidates(h.db, [], {})).rows).toEqual([]);
    expect((await listPayoutCandidates(h.db, [a.org.id], { accountPublicId: a.user.id, revenueOp: ">", revenueValue: 50.3 })).rows).toEqual([]);
    expect((await listPayoutCandidates(h.db, [a.org.id], { accountPublicId: a.user.id, revenueOp: ">", revenueValue: 50 })).total).toBe(1);
    expect(await listOrderCities(h.db, [a.org.id])).toEqual(["Calgary"]);
    expect(await listOrderCities(h.db, [])).toEqual([]);
  });
});

describe("account actions", () => {
  it("deleteMyAccount closes the account and queues the notice in one batch, only with the password", async () => {
    const m = await seedOrder(h.db, "active");
    await setOwnPassword(h.db, udeps, m.user.id, "pw");
    expect(await deleteMyAccount(h.db, udeps, m.user.id, { password: "nope" })).toEqual({ error: "Incorrect password" });
    expect((await user(m.user.id)).status).toBe("active");
    expect(await deleteMyAccount(h.db, udeps, m.user.id, { password: "pw" })).toEqual({});
    expect(await user(m.user.id)).toMatchObject({ status: "deleted", email: `deleted-${m.user.id}@deleted.invalid` });
    const queued = await h.db.select().from(s.relayOutbox).where(eq(s.relayOutbox.recipientEmail, m.user.email!));
    expect(queued).toHaveLength(1);
  });

  it("customers update their own contact and preferences; staff accounts are refused", async () => {
    const m = await seedOrder(h.db, "active");
    await updateMyContact(h.db, udeps, m.user.id, { phone: "403 555 0888" });
    expect((await user(m.user.id)).phone).toBe("+14035550888");
    await updateMyPreferences(h.db, udeps, m.user.id, { notifySms: true });
    expect((await user(m.user.id)).notifySms).toBe(true);
    await h.db.update(s.users).set({ role: "admin" }).where(eq(s.users.id, m.user.id));
    await expect(updateMyContact(h.db, udeps, m.user.id, { phone: "403 555 0455" })).rejects.toThrow("Account not found");
  });
});
