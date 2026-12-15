import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { clientPageData, clientsPageData, memberPageHref, organizationOverviewData, peoplePageData, personPageData, rolesPageData } from "../organization.page-data.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

describe("organization.page-data.d1", () => {
  it("loads overview, clients, client, people, person, and roles scoped to visible orgs", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    const [mem] = await h.db.insert(s.member).values({ organizationId: a.org.id, userId: a.user.id, role: "owner" } as never).returning();
    await h.db.insert(s.invitation).values({ organizationId: a.org.id, email: `inv-${a.org.id}@example.com`, role: "admin", status: "pending", expiresAt: new Date(Date.now() + 86_400_000) } as never);
    await h.db.insert(s.organizationRole).values({ organizationId: a.org.id, role: "ops", permission: JSON.stringify({ order: ["read"] }) } as never);

    expect((await clientsPageData(h.db, [], {}, async () => true)).rows).toEqual([]);
    const clients = await clientsPageData(h.db, [a.org.id], {}, async (id) => id === a.org.id);
    expect(clients.rows.map((r) => r.id)).toEqual([a.org.id]);

    expect(await clientPageData(h.db, [a.org.id], b.org.id, { selfUserId: a.user.id, roleOptions: [], canManage: true })).toBeNull();
    expect((await clientPageData(h.db, [a.org.id], a.org.id, { selfUserId: a.user.id, roleOptions: [], canManage: true }))!.staff).toHaveLength(1);

    const ov = await organizationOverviewData(h.db, [a.org.id], async () => true);
    expect(ov.clients).toHaveLength(1);
    expect(ov.pendingInvites).toBe(1);

    expect(await memberPageHref(h.db, [a.org.id], b.org.id, a.user.id)).toBe("/dashboard/organization/people");
    expect(await memberPageHref(h.db, [a.org.id], a.org.id, a.user.id)).toBe(`/dashboard/organization/people/${mem!.id}`);

    const people = await peoplePageData(h.db, { userId: a.user.id, visible: [a.org.id], activeOrgId: a.org.id }, {}, { options: [{ value: "owner", label: "owner" }], canInvite: true });
    expect(people.list.rows).toHaveLength(1);

    const person = await personPageData(h.db, { userId: a.user.id, visible: [a.org.id], activeOrgId: a.org.id }, mem!.id, {
      canUpdateMember: true,
      canCreateRole: true,
      options: [{ value: "owner", label: "owner" }],
      grantable: { order: ["read"] },
      canManageOrg: async () => true,
      roleChoicesFor: async () => [{ value: "owner", label: "owner" }],
    });
    expect(person?.data.member.memberId).toBe(mem!.id);

    const roles = await rolesPageData(h.db, [a.org.id], a.org.id, { grantable: {}, canCreate: true, canUpdate: true, canDelete: true, canManageMembers: true });
    expect(roles.roles.some((r) => r.name === "ops")).toBe(true);
  });
});
