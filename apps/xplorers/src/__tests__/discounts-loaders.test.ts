import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", () => {
  const chain = { validator: () => chain, handler: (fn: unknown) => fn };
  return { createServerFn: () => chain };
});
const calls: string[] = [];
const guard = vi.fn(async (permission: Record<string, string[]>) => {
  calls.push(`guard ${Object.entries(permission).map(([k, v]) => `${k}:${v.join(",")}`).join(" ")}`);
});
vi.mock("../lib/guarded", () => ({ guard }));
const data = (name: string) => vi.fn(async (..._args: unknown[]) => { calls.push(name); return { name }; });
const couponsPageData = data("couponsPageData");
const newCouponPageData = data("newCouponPageData");
const editCouponPageData = data("editCouponPageData");
const discountLogsPageData = data("discountLogsPageData");
vi.mock("@/lib/discounts/coupons.page-data", () => ({ couponsPageData, newCouponPageData, editCouponPageData, discountLogsPageData }));
const newDiscountPageData = data("newDiscountPageData");
const editDiscountPageData = data("editDiscountPageData");
vi.mock("@/lib/catalog/discount-form.page-data", () => ({ newDiscountPageData, editDiscountPageData }));
vi.mock("@/lib/catalog/discounts.page-data", () => ({ discountsPageData: data("discountsPageData") }));

const discounts = await import("../lib/discounts.fns");
const catalog = await import("../lib/catalog.fns");
const run = (fn: unknown, input?: unknown) => (fn as (args: { data: unknown }) => Promise<unknown>)({ data: input });

// The /dashboard/discounts layout asks for discount:read, and a server function is called on its own, so each one repeats it.
const LOADERS = [
  ["loadCoupons", discounts.loadCoupons, undefined, ["discount:read"], couponsPageData],
  ["loadDiscountLogs", discounts.loadDiscountLogs, undefined, ["discount:read"], discountLogsPageData],
  ["loadNewCoupon", discounts.loadNewCoupon, undefined, ["discount:read", "discount:create"], newCouponPageData],
  ["loadEditCoupon", discounts.loadEditCoupon, "cpn_1", ["discount:read", "discount:update"], editCouponPageData],
  ["loadNewDiscount", catalog.loadNewDiscount, undefined, ["discount:create"], newDiscountPageData],
  ["loadEditDiscount", catalog.loadEditDiscount, "dsc_1", ["discount:update"], editDiscountPageData],
] as const;

beforeEach(() => {
  calls.length = 0;
  vi.clearAllMocks();
});

describe("discounts and coupons loaders", () => {
  it.each(LOADERS)("%s checks its permissions before it reads anything", async (_name, fn, input, permissions, pageData) => {
    await run(fn, input);
    expect(calls.slice(0, permissions.length)).toEqual(permissions.map((p) => `guard ${p}`));
    expect(pageData).toHaveBeenCalledTimes(1);
  });

  it.each(LOADERS)("%s reads nothing when the permission is refused", async (_name, fn, input, _permissions, pageData) => {
    guard.mockRejectedValueOnce({ options: { href: "/no-access" } });
    await expect(run(fn, input)).rejects.toMatchObject({ options: { href: "/no-access" } });
    expect(pageData).not.toHaveBeenCalled();
  });

  it("the access check for the discounts area asks for discount:read", async () => {
    await run(discounts.checkDiscountsAccess);
    expect(guard).toHaveBeenCalledWith({ discount: ["read"] });
  });
});
