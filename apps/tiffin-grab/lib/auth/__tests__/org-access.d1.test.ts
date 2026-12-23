import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { bindDbForTests } from "@/db/d1/client";
import { memberRoleIn, rolePermissions, resolveMemberAccess } from "../org-access.d1";
import { resolveSessionVisibleOrgIds } from "../visible-orgs.d1";
import { hasGoogleLinked } from "../google-link.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

describe("org access on D1", () => {
  it("reads member roles, custom role permissions and visible orgs", async () => {
    const { org, user } = await seedOrder(h.db);
    const other = (await seedOrder(h.db)).org;
    await h.db.insert(s.member).values({ organizationId: org.id, userId: user.id, role: "admin,x-ab12" } as never);
    await h.db.insert(s.organizationRole).values({ organizationId: org.id, role: "x-ab12", permission: JSON.stringify({ order: ["read"] }) } as never);

    expect(await memberRoleIn(org.id, user.id)).toBe("admin,x-ab12");
    expect(await memberRoleIn(other.id, user.id)).toBeNull();
    expect(await rolePermissions(org.id, "x-ab12")).toEqual({ order: ["read"] });
    expect(await rolePermissions(org.id, "x-missing")).toBeNull();
    expect(resolveMemberAccess("x-ab12,gone", { "x-ab12": { order: ["read"] } })).toMatchObject({ roles: ["x-ab12"], unresolved: ["gone"] });

    const session = (orgId: string | null, platformRole: string | null = null) => ({ user: { id: user.id, platformRole }, session: { activeOrganizationId: orgId } });
    expect(await resolveSessionVisibleOrgIds(session(org.id))).toEqual([org.id]);
    expect(await resolveSessionVisibleOrgIds(session(other.id))).toEqual([]);
    expect(await resolveSessionVisibleOrgIds(session(null))).toEqual([]);
    expect(await resolveSessionVisibleOrgIds(session(null, "super_admin"))).toBe("all");
    expect(await resolveSessionVisibleOrgIds(null)).toEqual([]);
  });

  it("knows whether Google is linked", async () => {
    const { user } = await seedOrder(h.db);
    expect(await hasGoogleLinked(h.db, user.id)).toBe(false);
    await h.db.insert(s.account).values({ userId: user.id, accountId: "g1", providerId: "google" } as never);
    expect(await hasGoogleLinked(h.db, user.id)).toBe(true);
  });
});
