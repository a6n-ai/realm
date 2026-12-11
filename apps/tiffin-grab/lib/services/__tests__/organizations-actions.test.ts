import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { organization } from "@/db/schema";

// requirePermission needs a real request-scoped session; stub it like the other action
// tests (discounts-actions.test.ts) so the action runs outside a request. The
// point under test is the depth guard and the org row it produces.
vi.mock("@/lib/auth/guards", () => ({ requirePermission: async () => undefined, requirePermissionIn: async () => undefined, requireOwnerToGrant: async () => undefined }));
vi.mock("@/lib/web/cache", () => ({ revalidatePath: () => undefined }));

const { createClient, updateOrganizationAction } = await import("../organizations-actions");
const { getDefaultOrgId } = await import("../organizations.service");

let createdOrgIds: string[] = [];

async function reset() {
  if (createdOrgIds.length) await db.delete(organization).where(inArray(organization.id, createdOrgIds));
  createdOrgIds = [];
}

describe("createClient (integration)", () => {
  afterEach(reset);

  it("creates a client with no parent", async () => {
    const result = await createClient("Client Y", "test-client-y");

    expect(result.ok).toBe(true);
    if (result.ok) {
      createdOrgIds.push(result.id);
      const [row] = await db.select().from(organization).where(eq(organization.id, result.id)).limit(1);
      expect(row.parentOrganizationId).toBeNull();
      expect(row.clientCode).toBe("test-client-y");
      expect(row.isDefaultLocation).toBe(false);
    }
  });
});

/** The database may already hold a default client; unflags it so the test's own is the only one. Returns the undo. */
async function clearDefaultClient() {
  const had = await db.update(organization).set({ isDefaultLocation: false }).where(eq(organization.isDefaultLocation, true)).returning({ id: organization.id });
  return async () => {
    if (had.length) await db.update(organization).set({ isDefaultLocation: true }).where(inArray(organization.id, had.map((o) => o.id)));
  };
}

describe("getDefaultOrgId (integration)", () => {
  let restoreDefault = async () => {};
  beforeEach(async () => {
    restoreDefault = await clearDefaultClient();
  });
  afterEach(async () => {
    await reset();
    await restoreDefault();
  });

  it("is the client flagged as default, over the brand client code", async () => {
    const [flagged] = await db
      .insert(organization)
      .values({ name: "Flagged", clientCode: "test-flagged-default", isDefaultLocation: true })
      .returning({ id: organization.id });
    createdOrgIds = [flagged.id];

    expect(await getDefaultOrgId()).toBe(flagged.id);
  });
});

describe("updateOrganizationAction (integration)", () => {
  afterEach(reset);

  it("updates the organization and returns ok", async () => {
    const [org] = await db
      .insert(organization)
      .values({ name: "Before", clientCode: "test-update-action" })
      .returning({ id: organization.id });
    createdOrgIds = [org.id];

    const result = await updateOrganizationAction(org.id, {
      name: "After",
      clientCode: "test-update-action-2",
      region: null, city: null, address: null, latitude: null, longitude: null,
    });

    expect(result.ok).toBe(true);
    const [row] = await db.select().from(organization).where(eq(organization.id, org.id)).limit(1);
    expect(row.name).toBe("After");
  });
});
