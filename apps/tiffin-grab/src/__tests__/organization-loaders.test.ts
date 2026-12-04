import { beforeEach, describe, expect, it, vi } from "vitest";

// A server function is its handler here: what it returns is what reaches the browser.
vi.mock("@tanstack/react-start", () => {
  const chain = { validator: () => chain, handler: (fn: unknown) => fn };
  return { createServerFn: () => chain };
});
const order: string[] = [];
const guard = vi.fn(async () => void order.push("guard"));
vi.mock("../lib/guarded", () => ({ guard }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));
vi.mock("@/lib/services/organization.page-data", () => ({
  organizationFrame: async () => ({ canReadRoles: true }),
  organizationOverviewData: async () => ({ activity: [] }),
  clientsPageData: async () => ({ rows: [] }),
  clientPageData: async (id: string) => (id === "org_1" ? { id } : null),
  peoplePageData: async () => ({ rows: [] }),
  personPageData: async (id: string) => (id === "mem_1" ? { id } : null),
  rolesPageData: async () => ({ roles: [] }),
  memberPageHref: async (id: string) => {
    order.push("lookup");
    return `/dashboard/organization/people/${id}-member`;
  },
}));

const fns = await import("../lib/organization.fns");
const run = (fn: unknown, data?: unknown) => (fn as (args: { data: unknown }) => Promise<unknown>)({ data });
const beforeLoad = async (path: string, args: object) => {
  const { Route } = await import(/* @vite-ignore */ `../routes/dashboard/organization/${path}`);
  return (Route.options.beforeLoad as (a: object) => unknown)(args);
};

beforeEach(() => {
  vi.clearAllMocks();
  order.length = 0;
});

describe("organization loaders", () => {
  it.each(["loadOrganizationFrame", "loadOrganizationOverview", "loadClients", "loadClient", "loadMemberPageHref", "loadPeople", "loadPerson", "loadRoles"] as const)("%s needs member:update", async (name) => {
    await run(fns[name], name === "loadClients" || name === "loadPeople" ? {} : name === "loadPerson" ? "mem_1" : "org_1");
    expect(guard).toHaveBeenCalledWith({ member: ["update"] });
  });

  it("answers not found for a client the viewer cannot manage", async () => {
    await expect(run(fns.loadClient, "org_nope")).rejects.toThrow("NOT_FOUND");
  });

  it("needs ac:read as well on roles", async () => {
    await run(fns.loadRoles);
    expect(guard.mock.calls).toEqual([[{ member: ["update"] }], [{ ac: ["read"] }]]);
  });

  it("answers not found for a person the viewer cannot see", async () => {
    await expect(run(fns.loadPerson, "mem_nope")).rejects.toThrow("NOT_FOUND");
  });

  it("sends ?member= to that person, after the guard", async () => {
    await expect(run(fns.loadPeople, { member: "mem_1" })).rejects.toThrow("REDIRECT /dashboard/organization/people/mem_1");
    expect(guard).toHaveBeenCalled();
  });

  it("looks a member up only after the guard", async () => {
    await run(fns.loadMemberPageHref, "usr_1");
    expect(order).toEqual(["guard", "lookup"]);
  });
});

describe("organization redirects", () => {
  it.each([
    ["index", {}, "/dashboard/organization/overview"],
    ["access", {}, "/dashboard/organization/people"],
    ["invites", { search: {} }, "/dashboard/organization/people"],
    ["invites", { search: { status: "expired" } }, "/dashboard/organization/people?invite=expired"],
    ["members/index", { search: {} }, "/dashboard/organization/people"],
    ["members/index", { search: { role: "admin", q: "a b" } }, "/dashboard/organization/people?role=admin&q=a+b"],
    ["members/$id", { params: { id: "usr_1" } }, "/dashboard/organization/people/usr_1-member"],
  ])("%s goes where Next sends it", async (path, args, to) => {
    await expect(beforeLoad(path as string, args as object)).rejects.toThrow(new RegExp(`^REDIRECT ${(to as string).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
  });
});
