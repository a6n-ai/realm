import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { ContactTakenError, hasPassword, markPasswordUnset, setOwnPassword, setPin, setStatus, softDelete, updateContact, updatePreferences, updateProfile, updateUser, verifyPin, type StaffActor, type UserDeps } from "../users.service.d1";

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
