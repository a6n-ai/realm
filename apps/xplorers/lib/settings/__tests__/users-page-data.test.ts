import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ role: "admin" }));
const queryUsers = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth/session", () => ({ getSession: async () => ({ user: { id: "usr_self", role: state.role } }) }));
vi.mock("@/lib/services/users.service", () => ({ usersService: { queryUsers } }));

const { usersPageData } = await import("../users.page-data");

// A users row as the table query returns it: the whole users table plus the org names.
const dbRow = {
  id: 7n,
  publicId: "usr_1",
  name: "Ann",
  email: "ann@x.io",
  phone: "+65 5555 0000",
  role: "member",
  status: "active",
  passwordSet: true,
  createdAt: 1_700_000_000_000,
  orgNames: "Xplorers",
};

beforeEach(() => {
  state.role = "admin";
  queryUsers.mockReset().mockResolvedValue({ items: [dbRow], page: 0, size: 25, total: 1 });
});

describe("users page data", () => {
  it("an invite holder gets the invite roles", async () => {
    const out = await usersPageData({});
    expect(out.inviteRoles).toEqual([
      { value: "admin", label: "admin" },
      { value: "member", label: "member" },
    ]);
  });

  it("a viewer without staff:invite gets no invite roles", async () => {
    state.role = "member";
    const out = await usersPageData({});
    expect(out.inviteRoles).toEqual([]);
    expect(out.rows).toHaveLength(1);
  });

  it("rows carry only the six rendered columns", async () => {
    const out = await usersPageData({});
    expect(out.rows).toEqual([{ publicId: "usr_1", name: "Ann", email: "ann@x.io", role: "member", status: "active", orgNames: "Xplorers" }]);
    expect(out.selfPublicId).toBe("usr_self");
  });

  it("the list is staff only unless a role is searched", async () => {
    await usersPageData({});
    const staff = JSON.stringify(queryUsers.mock.calls[0]![0]);
    expect(staff).toContain("admin");
    expect(staff).toContain("member");
    queryUsers.mockClear();
    await usersPageData({ role: "user" });
    expect(queryUsers.mock.calls[0]![0]).toBeUndefined();
  });
});
