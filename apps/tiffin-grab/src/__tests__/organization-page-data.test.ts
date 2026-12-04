import { beforeEach, describe, expect, it, vi } from "vitest";

const managed = new Set(["org_brand"]);
const granted = new Set<string>();
vi.mock("@/lib/auth/org-access", () => ({ getOrgAccess: async () => ({ kind: "platform" }), effectivePermissions: () => ({}) }));
vi.mock("@/lib/auth/guards", () => ({ can: async (perm: Record<string, string[]>) => granted.has(Object.entries(perm)[0]!.join(":")), canIn: async (id: string) => managed.has(id) }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => ({ user: { id: "usr_me" }, session: { activeOrganizationId: "org_brand" } }) }));
vi.mock("@/lib/auth/visible-orgs", () => ({ resolveSessionVisibleOrgIds: async () => ["org_brand"] }));
vi.mock("@/lib/auth/role-options", () => ({ getRoleChoicesFor: async () => [{ value: "admin", label: "admin" }] }));
const listOrganizations = vi.fn(async () => [
  { id: "org_brand", name: "Brand", clientCode: "BR", parentOrganizationId: null, memberCount: 2 },
  { id: "org_other", name: "Other", clientCode: "OT", parentOrganizationId: "org_brand", memberCount: 5 },
]);
const getOrganization = vi.fn(async () => ({ id: "org_brand", name: "Brand", clientCode: "BR", region: null, city: "Toronto", address: null, latitude: null, longitude: null, parentOrganizationId: null, metadata: "meta-canary" }));
vi.mock("@/lib/services/organizations.service", () => ({
  listOrganizations,
  getOrganization,
  listFranchiseCities: async () => ["Toronto"],
  listCustomRoles: async () => [{ id: "orl_1", role: "packer", permission: { order: ["read"] } }],
  getRoleHolderCounts: async () => ({ packer: 1 }),
  listMembers: async () => [{ memberId: "mem_1", userId: "usr_1", email: "a@test.invalid", role: "owner, admin" }],
}));
vi.mock("@/app/(dashboard)/dashboard/organization/members/members-query", () => ({
  getMembersForOrgs: async () => [{ id: "usr_1", memberId: "mem_1", role: "admin", email: "staff-canary@test.invalid", phone: "phone-canary" }],
}));
vi.mock("@/app/(dashboard)/dashboard/organization/invites/invites-query", () => ({ countPendingInvites: async () => 1, getInvitationsForOrgs: async () => [] }));
vi.mock("@/lib/services/org-health-query", () => ({ loadOrgHealthRows: async () => ({ members: [], customRoles: [] }) }));
vi.mock("@/db/client", () => {
  const chain: Record<string, unknown> = { then: (done: (v: unknown) => unknown) => Promise.resolve([]).then(done) };
  for (const step of ["select", "from", "innerJoin", "where", "orderBy", "limit"]) chain[step] = () => chain;
  return { db: chain };
});

const data = await import("@/lib/services/organization.page-data");

beforeEach(() => {
  vi.clearAllMocks();
  granted.clear();
});

describe("organization data", () => {
  it("counts staff on the overview without sending their contact details", async () => {
    const out = await data.organizationOverviewData();
    expect(out.staff).toEqual([{ id: "usr_1", role: "admin" }]);
    expect(JSON.stringify(out)).not.toMatch(/canary/);
  });

  it("lists only the clients the viewer may manage", async () => {
    expect((await data.clientsPageData({})).rows.map((r) => r.id)).toEqual(["org_brand"]);
  });

  it("has no client the viewer cannot manage, and does not read it", async () => {
    expect(await data.clientPageData("org_other")).toBeNull();
    expect(getOrganization).not.toHaveBeenCalled();
  });

  it("sends the named client fields and each member's roles", async () => {
    const out = await data.clientPageData("org_brand");
    expect(JSON.stringify(out)).not.toMatch(/canary/);
    expect(out).toMatchObject({ isBrand: true, selfUserId: "usr_me", staff: [{ memberId: "mem_1", roles: ["owner", "admin"] }] });
  });

  it("sends an old member link to the membership page, or to People", async () => {
    expect(await data.memberPageHref("usr_1")).toBe("/dashboard/organization/people/mem_1");
    expect(await data.memberPageHref("usr_nope")).toBe("/dashboard/organization/people");
  });

  it("offers role changes only with the matching ac permission, and members only with member:update", async () => {
    let out = await data.rolesPageData();
    expect([out.canCreate, out.canUpdate, out.canDelete, out.members]).toEqual([false, false, false, null]);
    expect(out.roles.find((r) => r.name === "packer")).toMatchObject({ id: "orl_1", members: 1 });
    for (const [flag, perm] of [["canCreate", "ac:create"], ["canUpdate", "ac:update"], ["canDelete", "ac:delete"]] as const) {
      granted.clear();
      granted.add(perm);
      out = await data.rolesPageData();
      expect([out.canCreate, out.canUpdate, out.canDelete].filter(Boolean)).toHaveLength(1);
      expect(out[flag]).toBe(true);
    }
    granted.add("member:update");
    expect(JSON.stringify((await data.rolesPageData()).members)).not.toMatch(/phone/);
  });
});
