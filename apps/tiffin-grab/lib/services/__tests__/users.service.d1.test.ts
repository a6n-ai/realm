import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { ContactTakenError, hasPassword, markPasswordUnset, setOwnPassword, setPin, setStatus, softDelete, softDeleteSelf, updateContact, updatePreferences, updateProfile, updateUser, verifyPin, type StaffActor, type UserDeps } from "../users.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

const events: string[] = [];
const deps: UserDeps = {
  hashPassword: async (p) => `h:${p}`,
  verifyPassword: async (p, hash) => hash === `h:${p}`,
  phoneCountry: async () => "CA",
  authEvent: async (e) => { events.push(e.operation); },
};
const staffOf = (...orgs: string[]): StaffActor => ({ userId: "usr-staff", visible: orgs });
const user = async (id: string) => (await h.db.select().from(s.users).where(eq(s.users.id, id)))[0]!;
const sessions = (id: string) => h.db.select().from(s.session).where(eq(s.session.userId, id));

async function withSession(userId: string) {
  await h.db.insert(s.session).values({ token: `t-${userId}`, expiresAt: new Date(Date.now() + 1e6), userId } as never);
}

describe("admin writes", () => {
  it("setStatus revokes the sessions in the same batch, only for a visible user", async () => {
    const m = await seedOrder(h.db, "active");
    const other = await seedOrder(h.db, "active");
    await withSession(m.user.id);
    await expect(setStatus(h.db, deps, staffOf(other.org.id), m.user.id, "suspended")).rejects.toThrow("User not found");
    expect(await sessions(m.user.id)).toHaveLength(1);
    expect((await user(m.user.id)).status).toBe("active");
    await setStatus(h.db, deps, staffOf(m.org.id), m.user.id, "suspended");
    expect((await user(m.user.id)).status).toBe("suspended");
    expect(await sessions(m.user.id)).toHaveLength(0);
    await expect(setStatus(h.db, deps, staffOf(), m.user.id, "active")).rejects.toThrow("User not found");
  });

  it("softDelete tombstones the contact and the whitelist keeps updateUser off passwordSet", async () => {
    const m = await seedOrder(h.db, "active");
    await withSession(m.user.id);
    await updateUser(h.db, deps, staffOf(m.org.id), m.user.id, { name: "New", passwordSet: false, pinHash: "x" });
    const u = await user(m.user.id);
    expect(u.name).toBe("New");
    expect(u.passwordSet).toBe(true);
    expect(u.pinHash).toBeNull();
    await markPasswordUnset(h.db, deps, staffOf(m.org.id), m.user.id);
    expect((await user(m.user.id)).passwordSet).toBe(false);
    await softDelete(h.db, deps, staffOf(m.org.id), m.user.id);
    expect(await user(m.user.id)).toMatchObject({ status: "deleted", email: `deleted-${m.user.id}@deleted.invalid`, phone: null });
    expect(await sessions(m.user.id)).toHaveLength(0);
  });
});

describe("the WhatsApp connection of an account", () => {
  const connect = async (userId: string) => {
    await h.db.insert(s.whatsappLinks).values({ waUserId: `CA.${userId}`, userId, phone: "16475550142" });
    await h.db.insert(s.whatsappCodes).values({ waUserId: `CA.new.${userId}`, userId, codeHash: "hash", waitingFor: "code", expiresAt: Date.now() + 1e6 });
  };
  const connection = async (userId: string) => [
    (await h.db.select().from(s.whatsappLinks).where(eq(s.whatsappLinks.userId, userId))).length,
    (await h.db.select().from(s.whatsappCodes).where(eq(s.whatsappCodes.userId, userId))).length,
  ];

  it("goes when staff delete the account, and only that account's", async () => {
    const [m, other] = [await seedOrder(h.db, "active"), await seedOrder(h.db, "active")];
    await connect(m.user.id);
    await connect(other.user.id);
    await softDelete(h.db, deps, staffOf(m.org.id), m.user.id);
    expect(await connection(m.user.id)).toEqual([0, 0]);
    expect(await connection(other.user.id)).toEqual([1, 1]);
  });

  it("goes when the customer deletes their own account, and only that account's", async () => {
    const [m, other] = [await seedOrder(h.db, "active"), await seedOrder(h.db, "active")];
    await connect(m.user.id);
    await connect(other.user.id);
    await softDeleteSelf(h.db, deps, m.user.id);
    expect(await connection(m.user.id)).toEqual([0, 0]);
    expect(await connection(other.user.id)).toEqual([1, 1]);
  });

  it("stays while an account is suspended", async () => {
    const m = await seedOrder(h.db, "active");
    await connect(m.user.id);
    await setStatus(h.db, deps, staffOf(m.org.id), m.user.id, "suspended");
    expect(await connection(m.user.id)).toEqual([1, 1]);
  });
});

describe("account-wide writes", () => {
  it("a person who is also a member of another client, or a platform admin, is out of reach of a staff member who sees only one", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    await h.db.insert(s.member).values({ organizationId: b.org.id, userId: a.user.id, role: "admin" } as never);
    await withSession(a.user.id);
    const mine = staffOf(a.org.id);
    for (const op of [
      () => setStatus(h.db, deps, mine, a.user.id, "suspended"),
      () => updateUser(h.db, deps, mine, a.user.id, { name: "Hijack" }),
      () => softDelete(h.db, deps, mine, a.user.id),
      () => updateContact(h.db, deps, { kind: "staff", ...mine }, a.user.id, { email: "new-a@example.com" }),
    ]) await expect(op()).rejects.toThrow("User not found");
    expect(await user(a.user.id)).toMatchObject({ status: "active", email: a.user.email });
    expect(await sessions(a.user.id)).toHaveLength(1);
    await setStatus(h.db, deps, staffOf(a.org.id, b.org.id), a.user.id, "inactive");
    expect((await user(a.user.id)).status).toBe("inactive");

    const boss = await seedOrder(h.db, "active");
    await h.db.update(s.users).set({ platformRole: "super_admin" } as never).where(eq(s.users.id, boss.user.id));
    await expect(setStatus(h.db, deps, staffOf(boss.org.id), boss.user.id, "suspended")).rejects.toThrow("User not found");
    await setStatus(h.db, deps, { userId: "usr-root", visible: "all" }, boss.user.id, "inactive");
  });

  it("a customer with orders in two clients is out of reach of staff who see only one, and in reach of staff who see both", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({ userId: a.user.id } as never).where(eq(s.orders.id, b.order.id));
    await withSession(a.user.id);
    await expect(setStatus(h.db, deps, staffOf(a.org.id), a.user.id, "suspended")).rejects.toThrow("User not found");
    await expect(softDelete(h.db, deps, staffOf(b.org.id), a.user.id)).rejects.toThrow("User not found");
    expect((await user(a.user.id)).status).toBe("active");
    await setStatus(h.db, deps, staffOf(a.org.id, b.org.id), a.user.id, "suspended");
    expect((await user(a.user.id)).status).toBe("suspended");
  });

  it("a staff email change moves only the pending invites of their own clients", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    await h.db.update(s.users).set({ role: "member" } as never).where(eq(s.users.id, a.user.id));
    const inv = (organizationId: string) => ({ email: a.user.email!, organizationId, role: "admin", status: "pending", expiresAt: new Date(Date.now() + 1e6), inviterId: a.user.id });
    await h.db.insert(s.invitation).values([inv(a.org.id), inv(b.org.id)] as never);
    await updateContact(h.db, deps, { kind: "staff", ...staffOf(a.org.id) }, a.user.id, { email: `moved-${a.org.id.toLowerCase()}@example.com` });
    const rows = await h.db.select().from(s.invitation).where(eq(s.invitation.inviterId, a.user.id));
    expect(rows.find((r) => r.organizationId === a.org.id)!.email).toBe(`moved-${a.org.id.toLowerCase()}@example.com`);
    expect(rows.find((r) => r.organizationId === b.org.id)!.email).toBe(a.user.email);
  });
});

describe("updateContact", () => {
  it("names the holder only to staff who can see them, never to self-service or an outside admin", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    await h.db.update(s.users).set({ phone: "+14035550101" }).where(eq(s.users.id, b.user.id));
    const self = { kind: "self" as const, userId: a.user.id };
    await expect(updateContact(h.db, deps, self, a.user.id, { phone: "+14035550101" })).rejects.toThrow(/^That phone is already in use$/);
    const outside = { kind: "staff" as const, ...staffOf(a.org.id), nameClash: true };
    const err = await updateContact(h.db, deps, outside, a.user.id, { phone: "+14035550101" }).catch((e) => e);
    expect(err).not.toBeInstanceOf(ContactTakenError);
    expect(err.message).toBe("That phone is already in use");
    const inside = { kind: "staff" as const, ...staffOf(a.org.id, b.org.id), nameClash: true };
    const named = await updateContact(h.db, deps, inside, a.user.id, { phone: "+14035550101" }).catch((e) => e);
    expect(named).toBeInstanceOf(ContactTakenError);
    await expect(updateContact(h.db, deps, { kind: "self", userId: b.user.id }, a.user.id, { phone: "+14035550199" })).rejects.toThrow("User not found");
  });

  it("an email change starts unverified", async () => {
    const m = await seedOrder(h.db, "active");
    await h.db.update(s.users).set({ emailVerified: true }).where(eq(s.users.id, m.user.id));
    await updateContact(h.db, deps, { kind: "self", userId: m.user.id }, m.user.id, { email: `new-${m.user.id.toLowerCase()}@example.com` });
    expect(await user(m.user.id)).toMatchObject({ email: `new-${m.user.id.toLowerCase()}@example.com`, emailVerified: false });
  });
});

describe("self service", () => {
  it("validates profile and preferences, and maps a taken username", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    await updateProfile(h.db, deps, a.user.id, { username: "Taken_Name" });
    expect((await user(a.user.id)).username).toBe("taken_name");
    await expect(updateProfile(h.db, deps, b.user.id, { username: "taken_name" })).rejects.toThrow("That username is already taken");
    await expect(updateProfile(h.db, deps, b.user.id, { username: "no" })).rejects.toThrow(/3–30/);
    await updatePreferences(h.db, deps, a.user.id, { allergens: [" nuts ", ""], notifySms: true });
    expect(await user(a.user.id)).toMatchObject({ allergens: "nuts", notifySms: true });
  });

  it("setOwnPassword writes once; a second call is refused", async () => {
    const m = await seedOrder(h.db, "active");
    await h.db.update(s.users).set({ passwordSet: false }).where(eq(s.users.id, m.user.id));
    await setOwnPassword(h.db, deps, m.user.id, "pw-1");
    expect(await hasPassword(h.db, m.user.id)).toBe(true);
    expect((await user(m.user.id)).passwordSet).toBe(true);
    await expect(setOwnPassword(h.db, deps, m.user.id, "pw-2")).rejects.toThrow(/already have a password/);
    const acc = await h.db.select().from(s.account).where(eq(s.account.userId, m.user.id));
    expect(acc.map((r) => r.password)).toEqual(["h:pw-1"]);
  });

  it("PIN: staff only, five misses lock out, a hit resets", async () => {
    const m = await seedOrder(h.db, "active");
    await setOwnPassword(h.db, deps, m.user.id, "pw");
    await expect(setPin(h.db, deps, m.user.id, "pw", "7391")).rejects.toThrow();
    await h.db.update(s.users).set({ role: "admin" }).where(eq(s.users.id, m.user.id));
    await expect(setPin(h.db, deps, m.user.id, "wrong", "7391")).rejects.toThrow("Password is incorrect");
    await setPin(h.db, deps, m.user.id, "pw", "7391");
    for (let i = 0; i < 4; i++) expect(await verifyPin(h.db, deps, m.user.id, "5826")).toEqual({ ok: false });
    expect(await verifyPin(h.db, deps, m.user.id, "5826")).toEqual({ ok: false, forcePassword: true });
    expect((await user(m.user.id)).pinAttempts).toBe(0);
    expect(await verifyPin(h.db, deps, m.user.id, "7391")).toEqual({ ok: true });
    expect(events).toContain("login");
  });
});
