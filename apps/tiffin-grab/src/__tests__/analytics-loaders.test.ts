import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", () => {
  const chain = { validator: () => chain, handler: (fn: unknown) => fn };
  return { createServerFn: () => chain };
});
const guard = vi.fn();
vi.mock("../lib/guarded", () => ({ guard }));
const granted = new Set<string>();
vi.mock("@/lib/auth/guards", () => ({
  can: async (perm: Record<string, string[]>) => Object.entries(perm).every(([r, actions]) => actions.every((a) => granted.has(`${r}:${a}`))),
  requirePagePermission: vi.fn(),
}));
// Any query at all goes through the client; it answers nothing and never settles.
const dbRead = vi.fn();
const pending: unknown = new Proxy(function () {}, { get: (_, key) => (key === "then" ? () => {} : pending), apply: () => pending });
vi.mock("@/db/client", () => ({ db: new Proxy({}, { get: () => (dbRead(), pending) }), onCommit: vi.fn(), schema: {} }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => ({}) }));
let visible: string[] | "all" = "all";
vi.mock("@/lib/auth/visible-orgs", () => ({ resolveSessionVisibleOrgIds: async () => visible }));
const filterOptions = vi.fn(async (_: unknown, o: { tickets: boolean }) => ({ plans: [], mealSizes: [], zones: [], orgs: [], tickets: o.tickets ? [{ category: "delivery" }] : [] }));
vi.mock("@/lib/analytics/shared-filters", () => ({ getAnalyticsFilterOptions: filterOptions }));
class NoFranchiseAccessError extends Error {
  constructor(public reason: string) {
    super(reason);
  }
}
const resolveAnalyticsScope = vi.fn();
// The rest of the module stays real: queries need it to reach the client.
vi.mock("@/lib/analytics/metrics/scope", async (original) => ({ ...(await original<object>()), NoFranchiseAccessError, resolveAnalyticsScope }));
const getRevenueReport = vi.fn(() => new Promise(() => {}));
vi.mock("@/lib/analytics/revenue.service", () => ({ REVENUE_METHODS: ["stripe"], getRevenueReport, getRevenueCohortMix: vi.fn(() => new Promise(() => {})) }));

const fns = await import("../lib/analytics-pages.fns");
type Out = Record<string, unknown> & { state?: string; filters: { revenueFacets: unknown[]; complaintFacets: unknown[]; options: { tickets: unknown[] } } };
const run = (fn: unknown, data: Record<string, string> = {}) => (fn as (args: { data: unknown }) => Promise<Out>)({ data });
const tabs = ["loadOverview", "loadRevenue", "loadProfitability", "loadProducts", "loadOperations", "loadCustomers", "loadLeads", "loadEmployees", "loadComplaints"] as const;

beforeEach(() => {
  vi.clearAllMocks();
  granted.clear();
  visible = "all";
  resolveAnalyticsScope.mockResolvedValue({ orgIds: "all", visible: "all", fromMs: 0, toMs: 86_400_000, tz: "America/Toronto", plans: [], mealSizes: [], zones: [], extra: {} });
});

describe("analytics loaders", () => {
  it.each(["loadAnalyticsShell", "loadAnalyticsIndex", ...tabs] as const)("%s needs analytics:read", async (name) => {
    await run(fns[name]);
    expect(guard).toHaveBeenCalledWith({ analytics: ["read"] });
  });

  it("offers revenue facets only with finance:read and ticket options only with ticket:read", async () => {
    const without = await run(fns.loadAnalyticsShell);
    expect([without.filters.revenueFacets, without.filters.complaintFacets, without.filters.options.tickets]).toEqual([[], [], []]);
    granted.add("finance:read").add("ticket:read");
    const withBoth = await run(fns.loadAnalyticsShell);
    expect(withBoth.filters.revenueFacets).toHaveLength(1);
    expect(withBoth.filters.options.tickets).toHaveLength(1);
  });

  it("reads nothing for a viewer with no franchise", async () => {
    visible = [];
    granted.add("finance:read");
    expect((await run(fns.loadAnalyticsShell)).noAccess).toBe(true);
    for (const name of tabs) expect((await run(fns[name])).state).toBe("denied");
    expect(filterOptions).not.toHaveBeenCalled();
    expect(resolveAnalyticsScope).not.toHaveBeenCalled();
    expect(getRevenueReport).not.toHaveBeenCalled();
  });

  it.each(tabs)("%s queries nothing without the tab's permissions", async (name) => {
    // The overview needs all four of its permissions, so three of them are not enough.
    if (name === "loadOverview") granted.add("order:read").add("customer:read").add("ticket:read");
    expect(await run(fns[name])).toEqual({ state: "denied" });
    expect(getRevenueReport).not.toHaveBeenCalled();
    expect(dbRead).not.toHaveBeenCalled();
  });

  it("customers needs order:read as well as customer:read", async () => {
    granted.add("customer:read");
    expect(await run(fns.loadCustomers)).toEqual({ state: "denied" });
    expect(dbRead).not.toHaveBeenCalled();
    granted.add("order:read");
    expect((await run(fns.loadCustomers)).state).toBe("ready");
    expect(dbRead).toHaveBeenCalled();
  });

  it.each(tabs)("%s answers a hidden franchise with the way back and no figures", async (name) => {
    resolveAnalyticsScope.mockRejectedValue(new NoFranchiseAccessError("org_not_visible"));
    const out = await run(fns[name], { org: "org_other", range: "7d" });
    expect(out).toEqual({ state: "unavailable", href: expect.stringContaining("?range=7d") });
    expect(getRevenueReport).not.toHaveBeenCalled();
  });

  it("the index lands on the first tab the viewer can open", async () => {
    granted.add("inquiry:read");
    expect(await run(fns.loadAnalyticsIndex)).toBe("/dashboard/analytics/leads");
  });
});
