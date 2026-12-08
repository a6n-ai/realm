import { Column, is } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

// A server function is its handler here: what it returns is what reaches the browser.
vi.mock("@tanstack/react-start", () => {
  const chain = { validator: () => chain, handler: (fn: unknown) => fn };
  return { createServerFn: () => chain };
});
const granted = new Set<string>();
vi.mock("@/lib/auth/guards", () => ({ can: async (perm: Record<string, string[]>) => granted.has(Object.keys(perm)[0]!) }));
const guard = vi.fn();
vi.mock("../lib/guarded", () => ({ guard }));
vi.mock("@/lib/list/default-month", () => ({
  withDefaultMonth: async (sp: object) => sp,
  withListDates: async (sp: object) => sp,
  epochBoundsWhere: () => undefined,
}));
vi.mock("@/lib/settings", () => ({ getMoneyFormatter: async () => (n: number) => `$${n}` }));
vi.mock("@/lib/coupons/discount-policy-settings", () => ({ getDiscountPolicy: async () => ({ enabledKinds: [], repDaily: { enabled: false, defaultCapPct: 0, defaultCapAmount: 0, defaultDailyUses: 1, codeValidityHours: 48, perRep: {} } }) }));
const getPaymentConfig = vi.fn(async () => ({ methods: [{ id: "etransfer", label: "method-canary" }] }));
vi.mock("@/lib/payments/payment-config", () => ({ getPaymentConfig }));
vi.mock("@/lib/catalog/food-category-ref", () => ({ foodCategoryRef: async () => [] }));
vi.mock("@/lib/customer-groups/customer-groups.service", () => ({ findCustomerGroup: async (id: string) => (id === "cgg_1" ? { publicId: "cgg_1", name: "G", memberCount: 1 } : null) }));
const listStaffCodes = vi.fn(async () => ({ rows: [], agg: { issued: 0, used: 0, open: 0, given: "0" }, total: 0 }));
vi.mock("@/lib/coupons/staff-codes.service", () => ({ STAFF_CODE_SORT_COLUMNS: ["created"], listCodeIssuers: async () => [{ publicId: "usr_s", name: null, email: "staff@test.invalid" }], listStaffCodes }));

const selected: Record<string, unknown>[] = [];
vi.mock("@/db/client", () => ({
  db: {
    select: (fields: Record<string, unknown>) => {
      selected.push(fields);
      const rows = "redemptions" in fields ? [{ redemptions: 0, discounted: "0", coupons: 0, customers: 0 }] : "total" in fields ? [{ total: 0 }] : [];
      const chain: Record<string, unknown> = { then: (done: (v: unknown) => unknown) => Promise.resolve(rows).then(done) };
      for (const step of ["from", "innerJoin", "leftJoin", "where", "groupBy", "orderBy", "limit", "offset"]) chain[step] = () => chain;
      return chain;
    },
  },
}));

const fns = await import("../lib/discounts.fns");
type Out = Record<string, unknown>;
const run = (fn: unknown, data: Record<string, string> = {}) => (fn as (args: { data: unknown }) => Promise<Out>)({ data });
const redemptionRows = () => selected.find((f) => "orderPublicId" in f)!;

beforeEach(() => {
  vi.clearAllMocks();
  granted.clear();
  selected.length = 0;
});

describe("discounts loaders", () => {
  it.each(["loadCoupons", "loadDiscountKinds", "loadDiscountLogs", "loadRepAllowance", "loadStaffCodes"] as const)("%s needs discount:read", async (name) => {
    await run(fns[name]);
    expect(guard).toHaveBeenCalledWith({ discount: ["read"] });
  });

  it("reads payment methods only for a viewer with finance:read", async () => {
    expect(JSON.stringify(await run(fns.loadCoupons))).not.toContain("method-canary");
    expect(getPaymentConfig).not.toHaveBeenCalled();
    granted.add("finance");
    expect(JSON.stringify(await run(fns.loadCoupons))).toContain("method-canary");
  });

  it("says so when the group a new coupon was asked for does not exist", async () => {
    expect((await run(fns.loadCoupons, { newForGroup: "cgg_nope" })).groupMissing).toBe(true);
    expect((await run(fns.loadCoupons, { newForGroup: "cgg_1" })).groupMissing).toBe(false);
  });

  it("selects no customer or redeemer email in the logs without customer:read", async () => {
    expect((await run(fns.loadDiscountLogs, { sort: "user" })).sort).toMatchObject({ column: "time" });
    expect([is(redemptionRows().email, Column), is(redemptionRows().redeemedByEmail, Column)]).toEqual([false, false]);
    selected.length = 0;
    granted.add("customer");
    await run(fns.loadDiscountLogs);
    expect([is(redemptionRows().email, Column), is(redemptionRows().redeemedByEmail, Column)]).toEqual([true, true]);
  });

  it("asks for staff codes' customers only with customer:read", async () => {
    await run(fns.loadStaffCodes);
    expect(listStaffCodes).toHaveBeenLastCalledWith(expect.objectContaining({ canCustomer: false }));
    granted.add("customer");
    await run(fns.loadStaffCodes);
    expect(listStaffCodes).toHaveBeenLastCalledWith(expect.objectContaining({ canCustomer: true }));
  });
});
