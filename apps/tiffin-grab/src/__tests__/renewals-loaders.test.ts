import { beforeEach, describe, expect, it, vi } from "vitest";

// A server function is its handler here: what it returns is what reaches the browser.
vi.mock("@tanstack/react-start", () => {
  const chain = { validator: () => chain, handler: (fn: unknown) => fn };
  return { createServerFn: () => chain };
});
const guard = vi.fn();
vi.mock("../lib/guarded", () => ({ guard }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
const renewalPlanList = vi.fn(async () => ({ rows: ["plan-row"], total: 1, today: "2026-12-04" }));
const renewedCustomerList = vi.fn(async () => ({ rows: ["customer-row"], total: 1, today: "2026-12-04" }));
vi.mock("@/lib/renewals/renewals.page-data", () => ({
  renewalsFrame: async (search: { tab?: string }) => ({ f: { tab: search.tab === "customers" ? "customers" : "renewals" }, page: 0, size: 25 }),
  renewalCounts: async () => ({ plans: 1 }),
  renewalPlanList,
  renewedCustomerList,
  renewalCustomerPageData: async (id: string) => (id === "usr_1" ? { data: id } : null),
}));

const fns = await import("../lib/renewals.fns");
const run = (fn: unknown, data: unknown) => (fn as (args: { data: unknown }) => Promise<Record<string, unknown>>)({ data });

beforeEach(() => vi.clearAllMocks());

describe("renewals loaders", () => {
  it("both need order:read", async () => {
    await run(fns.loadRenewals, {});
    await run(fns.loadRenewalCustomer, "usr_1");
    expect(guard.mock.calls).toEqual([[{ order: ["read"] }], [{ order: ["read"] }]]);
  });

  it("reads only the list of the open tab", async () => {
    expect(JSON.stringify(await run(fns.loadRenewals, {}))).toContain("plan-row");
    expect(renewedCustomerList).not.toHaveBeenCalled();
    vi.clearAllMocks();
    expect(JSON.stringify(await run(fns.loadRenewals, { tab: "customers" }))).toContain("customer-row");
    expect(renewalPlanList).not.toHaveBeenCalled();
  });

  it("answers not found for a customer who cannot be seen", async () => {
    await expect(run(fns.loadRenewalCustomer, "usr_nope")).rejects.toThrow("NOT_FOUND");
  });
});
