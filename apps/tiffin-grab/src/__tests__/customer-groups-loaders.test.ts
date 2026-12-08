import { beforeEach, describe, expect, it, vi } from "vitest";

// A server function is its handler here: what it returns is what reaches the browser.
vi.mock("@tanstack/react-start", () => {
  const chain = { validator: () => chain, handler: (fn: unknown) => fn };
  return { createServerFn: () => chain };
});
const granted = new Set<string>();
vi.mock("@/lib/auth/guards", () => ({ can: async (perm: Record<string, string[]>) => granted.has(Object.keys(perm)[0]!) }));
vi.mock("../lib/guarded", () => ({ guard: vi.fn() }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("@/lib/settings", () => ({ getAppSettings: async () => ({ timezone: "America/Toronto" }) }));
vi.mock("@/lib/services/customer-payouts.service", () => ({ listOrderCities: async () => ["Toronto"], MAX_REVIEW_ROWS: 500 }));

const row = { publicId: "cgg_1", name: "Brampton", createdAt: 1, createdBy: "A", memberCount: 1, lastAction: null };
const customerGroupStats = vi.fn(async () => ({ groups: 1, members: 1, actions: 777, coinsViaGroups: 888, emailsSent: 0 }));
const getCustomerGroup = vi.fn(async (id: string) => (id === "cgg_1" ? { group: { ...row, filters: { note: "filters-canary" }, contactListPublicId: "list-canary" }, members: [] } : null));
const listGroupActions = vi.fn(async () => []);
vi.mock("@/lib/customer-groups/customer-groups.service", () => ({
  customerGroupStats,
  getCustomerGroup,
  listGroupActions,
  listCustomerGroups: async () => ({ rows: [row], total: 1 }),
  groupStats: () => ({ members: 1, emailOn: 0, coinsGiven: 999, actionsRun: 0, lastAction: null }),
}));

const fns = await import("../lib/customer-groups.fns");
const run = (fn: unknown, data: unknown) => (fn as (args: { data: unknown }) => Promise<Record<string, unknown>>)({ data });
const wire = (value: unknown) => JSON.stringify(value);

beforeEach(() => {
  vi.clearAllMocks();
  granted.clear();
});

describe("customer group list loader", () => {
  it("keeps coin figures from a viewer without wallet:read", async () => {
    const out = wire(await run(fns.loadCustomerGroups, {}));
    expect(customerGroupStats).toHaveBeenCalledWith(expect.anything(), { wallet: false });
    expect(out).not.toContain("777");
    expect(out).not.toContain("888");
    granted.add("wallet");
    expect(wire(await run(fns.loadCustomerGroups, {}))).toContain("888");
  });
});

describe("customer group loader", () => {
  it("asks the services for nothing the viewer may not see, and keeps coin totals out", async () => {
    const out = wire(await run(fns.loadCustomerGroup, "cgg_1"));
    expect(getCustomerGroup).toHaveBeenCalledWith("cgg_1", { wallet: false, finance: false });
    expect(listGroupActions).toHaveBeenCalledWith("cgg_1", { wallet: false });
    expect(out).not.toContain("999");
  });
  it("passes both permissions on for a viewer who holds them", async () => {
    granted.add("wallet").add("finance");
    const out = wire(await run(fns.loadCustomerGroup, "cgg_1"));
    expect(getCustomerGroup).toHaveBeenCalledWith("cgg_1", { wallet: true, finance: true });
    expect(out).toContain("999");
  });
  it("sends the group row only, not its saved filters or contact list", async () => {
    const out = wire(await run(fns.loadCustomerGroup, "cgg_1"));
    expect(out).toContain("Brampton");
    expect(out).not.toContain("filters-canary");
    expect(out).not.toContain("list-canary");
  });
  it("answers not found for a group that does not exist", async () => {
    await expect(run(fns.loadCustomerGroup, "cgg_nope")).rejects.toThrow("NOT_FOUND");
  });
});
