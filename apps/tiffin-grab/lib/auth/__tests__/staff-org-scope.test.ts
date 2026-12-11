// @vitest-db
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";

// Server functions resolve the request org from the `franchise` cookie, which the browser sets: `cookieOrg` is that value.
const ctx = vi.hoisted(() => ({ session: null as unknown, cookieOrg: "" }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => ctx.session }));
vi.mock("@/lib/tenant/resolve-request-org", () => ({ resolveRequestOrg: async () => ctx.cookieOrg }));
vi.mock("@/lib/revalidate", () => ({ revalidateDelivery: () => {} }));
vi.mock("@/lib/web/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/catalog/load", () => ({ invalidateCatalogSnapshot: async () => {} }));
vi.mock("@/lib/landing/public-cache", () => ({ evictPublicPages: async () => {} }));

const { db } = await import("@/db/client");
const { users, organization, member, deliveryZones, deliveryChargeConfigs } = await import("@/db/schema");
const { deliveryService } = await import("@/lib/services/delivery.service");
const { retireZoneAction, saveStoreOriginAction } = await import("@/app/(dashboard)/dashboard/delivery/charges/actions");
const { deliveryZonesPageData } = await import("@/lib/services/delivery.page-data");
const { createClient, searchUsersByEmailAction } = await import("@/lib/services/organizations-actions");

const mark = `staff-org-${Date.now()}`;
let mine = "";
let other = "";
let userId = 0n;
const zoneIds: bigint[] = [];

const zone = async (organizationId: string | null, name: string) => {
  const [z] = await db.insert(deliveryZones).values({ name: `${mark}-${name}`, postalPrefixes: ["Z9Z"], active: true, organizationId }).returning();
  zoneIds.push(z!.id);
  return z!;
};
const isActive = async (id: bigint) => (await db.select({ active: deliveryZones.active }).from(deliveryZones).where(eq(deliveryZones.id, id)))[0]!.active;

/** The database may already hold a default client; unflags it so the test's own is the only one. Returns the undo. */
async function clearDefaultClient() {
  const had = await db.update(organization).set({ isDefaultLocation: false }).where(eq(organization.isDefaultLocation, true)).returning({ id: organization.id });
  return async () => {
    if (had.length) await db.update(organization).set({ isDefaultLocation: true }).where(inArray(organization.id, had.map((o) => o.id)));
  };
}

/** Runs `body` signed in as an admin of a default client made for the test. */
async function asDefaultClient(body: (main: string) => Promise<void>) {
  const restoreDefault = await clearDefaultClient();
  const [{ id: main }] = await db.insert(organization).values({ name: "Main", clientCode: `${mark}-main`, isDefaultLocation: true }).returning({ id: organization.id });
  await db.insert(member).values({ organizationId: main, userId, role: "admin" });
  const before = ctx.session as { user: object };
  ctx.session = { user: before.user, session: { activeOrganizationId: main } };
  try {
    await body(main);
  } finally {
    ctx.session = before;
    await db.delete(member).where(eq(member.organizationId, main));
    await db.delete(organization).where(eq(organization.id, main));
    await restoreDefault();
  }
}

describe("staff requests act on the active organization, not the cookie's", () => {
  beforeAll(async () => {
    [{ id: mine }] = await db.insert(organization).values({ name: "Mine", clientCode: `${mark}-a` }).returning({ id: organization.id });
    [{ id: other }] = await db.insert(organization).values({ name: "Other", clientCode: `${mark}-b` }).returning({ id: organization.id });
    const [u] = await db.insert(users).values({ email: `${mark}@x.test`, name: "Admin", role: "admin", createdAt: Date.now() }).returning();
    userId = u!.id;
    await db.insert(member).values({ organizationId: mine, userId, role: "admin" });
    ctx.session = { user: { id: u!.publicId, role: "admin", platformRole: null }, session: { activeOrganizationId: mine } };
  });

  afterAll(async () => {
    await db.delete(deliveryZones).where(inArray(deliveryZones.id, zoneIds));
    await db.delete(member).where(eq(member.userId, userId));
    await db.delete(users).where(eq(users.id, userId));
    await db.delete(organization).where(inArray(organization.id, [mine, other]));
  });

  it("refuses to retire another organization's zone", async () => {
    const z = await zone(other, "theirs");
    ctx.cookieOrg = other;
    expect(await retireZoneAction(z.publicId)).toHaveProperty("error");
    expect(await isActive(z.id)).toBe(true);
  });

  it("ignores the cookie when retiring its own zone", async () => {
    ctx.cookieOrg = other;
    const z = await zone(mine, "own");
    expect(await retireZoneAction(z.publicId)).toHaveProperty("ok");
    expect(await isActive(z.id)).toBe(false);
  });

  it("refuses to retire a shared zone, which belongs to the default client", async () => {
    const z = await zone(null, "shared");
    expect(await retireZoneAction(z.publicId)).toHaveProperty("error");
    expect(await isActive(z.id)).toBe(true);
  });

  it("keeps the default client out of another client's zones", async () => {
    const theirs = await zone(other, "not-ours");
    const shared = await zone(null, "ours");
    await asDefaultClient(async () => {
      const ids = (await deliveryZonesPageData()).zones.map((z) => z.publicId);
      expect(ids).toContain(shared.publicId);
      expect(ids).not.toContain(theirs.publicId);
      expect(await retireZoneAction(theirs.publicId)).toHaveProperty("error");
      expect(await isActive(theirs.id)).toBe(true);
      expect(await retireZoneAction(shared.publicId)).toHaveProperty("ok");
    });
  });

  it("does not list another organization's zones", async () => {
    const own = await zone(mine, "listed");
    const theirs = await zone(other, "hidden");
    ctx.cookieOrg = other;
    const ids = (await deliveryZonesPageData()).zones.map((z) => z.publicId);
    expect(ids).toContain(own.publicId);
    expect(ids).not.toContain(theirs.publicId);
  });

  it("does not let another client's admin add a client", async () => {
    const [{ id: main }] = await db.insert(organization).values({ name: "Gate", clientCode: `${mark}-gate`, isDefaultLocation: true }).returning({ id: organization.id });
    const code = `${mark}-refused`;
    try {
      await expect(createClient("Refused", code)).rejects.toThrow();
      expect(await db.select().from(organization).where(eq(organization.clientCode, code))).toEqual([]);
    } finally {
      const made = await db.select({ id: organization.id }).from(organization).where(eq(organization.clientCode, code));
      for (const { id } of made) {
        await db.delete(member).where(eq(member.organizationId, id));
        await db.delete(organization).where(eq(organization.id, id));
      }
      await db.delete(organization).where(eq(organization.id, main));
    }
  });

  it("does not let another client's admin search every account by email", async () => {
    await expect(searchUsersByEmailAction(mark)).rejects.toThrow();
    await asDefaultClient(async () => {
      expect((await searchUsersByEmailAction(mark)).map((u) => u.email)).toContain(`${mark}@x.test`);
    });
  });

  it("saves the default client's settings to the shared row the public site reads", async () => {
    const saved = eq(deliveryChargeConfigs.storeLat, "43.123456");
    await asDefaultClient(async (main) => {
      try {
        expect(await saveStoreOriginAction(43.123456, -79.654321)).toHaveProperty("ok");
        expect(await db.select({ org: deliveryChargeConfigs.organizationId }).from(deliveryChargeConfigs).where(saved)).toEqual([{ org: null }]);
        // The public site asks with the client's own id and must still find it.
        expect(await deliveryService.getStoreOrigin(main)).toEqual({ lat: 43.123456, lng: -79.654321 });
      } finally {
        await db.delete(deliveryChargeConfigs).where(saved);
      }
    });
  });
});
