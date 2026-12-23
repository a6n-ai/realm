import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { addMember, getDefaultOrgId, getOrganization, listMembers, listMembershipsForUser, listOrganizations, searchUsersByEmail, updateOrganization } from "../organizations.service.d1";
import { addMemberAction, createClient, removeMemberAction, searchUsersByEmailAction, type OrgGuards } from "../organizations-actions.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

const guards: OrgGuards = {
  requirePermissionIn: async () => {},
  roleOptions: async () => [{ value: "owner" }, { value: "admin" }],
  requireOwnerToGrant: async () => {},
  requireCanAssignRole: async () => {},
  requireCanActOnRoles: async () => {},
};
const members = (orgId: string) => h.db.select().from(s.member).where(eq(s.member.organizationId, orgId));

describe("organizations service", () => {
  it("reads and writes only inside the caller's organizations", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    expect((await listOrganizations(h.db, [a.org.id])).map((o) => o.id)).toEqual([a.org.id]);
    expect(await listOrganizations(h.db, [])).toEqual([]);
    expect(await getOrganization(h.db, b.org.id, [a.org.id])).toBeNull();
    expect(await getOrganization(h.db, a.org.id, [a.org.id])).toMatchObject({ id: a.org.id });
    const fields = { name: "Hidden", clientCode: "X", region: null, city: null, address: null, latitude: null, longitude: null };
    expect(await updateOrganization(h.db, [a.org.id], b.org.id, fields)).toEqual({ ok: false, error: "Organization not found." });
    expect((await h.db.select().from(s.organization).where(eq(s.organization.id, b.org.id)))[0]!.name).not.toBe("Hidden");
    await addMember(h.db, "all", a.org.id, a.user.id, "admin");
    await addMember(h.db, "all", a.org.id, a.user.id, "owner");
    expect((await listMembers(h.db, [a.org.id], a.org.id)).map((m) => m.role)).toEqual(["admin"]);
    expect(await listMembers(h.db, [b.org.id], a.org.id)).toEqual([]);
    expect(await listMembershipsForUser(h.db, [b.org.id], a.user.id)).toEqual([]);
    expect((await listMembershipsForUser(h.db, [a.org.id], a.user.id)).map((m) => m.role)).toEqual(["admin"]);
    await expect(addMember(h.db, [b.org.id], a.org.id, a.user.id, "admin")).rejects.toThrow("Organization not found");
  });

  it("a person tied to another client cannot be added as a member, and nothing is written", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    await expect(addMember(h.db, [a.org.id], a.org.id, b.user.id, "admin")).rejects.toThrow("User not found");
    expect(await listMembershipsForUser(h.db, "all", b.user.id)).toEqual([]);
    const lone = (await h.db.insert(s.users).values({ email: `lone2-${a.org.id}@example.com`, bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never).returning())[0]!;
    await addMember(h.db, [a.org.id], a.org.id, lone.id, "admin");
    await addMember(h.db, [a.org.id], a.org.id, a.user.id, "admin");
    expect((await listMembers(h.db, "all", a.org.id)).length).toBe(2);
  });

  it("user search never matches a user tied to a hidden organization", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    const lone = (await h.db.insert(s.users).values({ email: `lonely-${a.org.id}@example.com`, bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never).returning())[0]!;
    expect((await searchUsersByEmail(h.db, [a.org.id], a.user.email!)).map((u) => u.publicId)).toEqual([a.user.id]);
    expect(await searchUsersByEmail(h.db, [a.org.id], b.user.email!)).toEqual([]);
    expect((await searchUsersByEmail(h.db, [a.org.id], "lonely-")).map((u) => u.publicId)).toContain(lone.id);
    expect(await searchUsersByEmail(h.db, [], a.user.email!)).toEqual([]);
    expect(await searchUsersByEmail(h.db, "all", "%")).toEqual([]);
  });
});

describe("organization actions", () => {
  it("creates a client with its owner in one batch, and refuses a taken code", async () => {
    const a = await seedOrder(h.db, "active");
    await h.db.update(s.organization).set({ isDefaultLocation: true }).where(eq(s.organization.id, a.org.id));
    const actor = { userId: a.user.id, visible: [a.org.id] };
    const made = await createClient(h.db, actor, guards, {}, "North", `north-${a.org.id}`);
    expect(made.ok).toBe(true);
    if (made.ok) expect((await members(made.id)).map((m) => [m.userId, m.role])).toEqual([[a.user.id, "owner"]]);
    expect(await createClient(h.db, actor, guards, {}, "Again", `north-${a.org.id}`)).toEqual({ ok: false, error: "That client code is already in use." });
    await expect(createClient(h.db, { userId: a.user.id, visible: [] }, guards, {}, "X", "x-code")).rejects.toThrow();
    expect(await getDefaultOrgId(h.db)).toBe(a.org.id);
  });

  it("never removes the last owner, even for two removals at once", async () => {
    const a = await seedOrder(h.db, "active");
    const u2 = (await h.db.insert(s.users).values({ email: `u2-${a.org.id}@example.com`, bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never).returning())[0]!;
    const u3 = (await h.db.insert(s.users).values({ email: `u3-${a.org.id}@example.com`, bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never).returning())[0]!;
    await h.db.insert(s.member).values([{ organizationId: a.org.id, userId: u2.id, role: "owner" }, { organizationId: a.org.id, userId: u3.id, role: "owner" }] as never);
    const actor = { userId: a.user.id, visible: [a.org.id] };
    const res = await Promise.all([removeMemberAction(h.db, actor, guards, {}, a.org.id, u2.id), removeMemberAction(h.db, actor, guards, {}, a.org.id, u3.id)]);
    expect(res.filter((r) => r.ok)).toHaveLength(1);
    expect(await members(a.org.id)).toHaveLength(1);
    const last = (await members(a.org.id))[0]!;
    expect(await removeMemberAction(h.db, actor, guards, {}, a.org.id, last.userId!)).toEqual({ ok: false, error: "An organization needs at least one owner" });
    expect(await removeMemberAction(h.db, { ...actor, userId: last.userId! }, guards, {}, a.org.id, last.userId!)).toEqual({ ok: false, error: "You can't remove yourself from the organization." });
  });

  it("add member checks the role and the organization, search is gated to the default client", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    const actor = { userId: a.user.id, visible: [a.org.id] };
    expect(await addMemberAction(h.db, actor, guards, {}, a.org.id, b.user.id, "nope")).toEqual({ ok: false, error: "Unknown role." });
    expect(await addMemberAction(h.db, actor, guards, {}, b.org.id, b.user.id, "admin")).toMatchObject({ ok: false });
    expect(await addMemberAction(h.db, actor, guards, {}, a.org.id, b.user.id, "admin")).toEqual({ ok: false, error: "User not found" });
    const lone = (await h.db.insert(s.users).values({ email: `lone3-${a.org.id}@example.com`, bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never).returning())[0]!;
    expect(await addMemberAction(h.db, actor, guards, {}, a.org.id, lone.id, "admin")).toEqual({ ok: true });
    await expect(searchUsersByEmailAction(h.db, { userId: a.user.id, visible: [] }, guards, "a")).rejects.toThrow();
  });
});
