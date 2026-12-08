import { beforeEach, describe, expect, it, vi } from "vitest";

// Every money figure below carries 987654: without finance:read none of it may be answered.
const getPaidByTier = vi.fn(async () => [{ key: "budget", tier: "Budget", paid: 987654 }]);
const getPaidByTierAndDiet = vi.fn(async () => [{ tierKey: "budget", tier: "Budget", diet: "Veg", paid: 987654 }]);
const getAddonSales = vi.fn(async () => [{ name: "Roti", amount: 987654, qty: 3 }]);
const revenueTotals = vi.fn(async () => ({ net: 987654 }));
vi.mock("@/lib/analytics/products.service", () => ({
  getPaidByTier,
  getPaidByTierAndDiet,
  getAddonSales,
  getSizeSales: async () => [{ plan: "Veg", size: "Small", custom: false, revenue: 987654, tiffins: 1 }],
  getProductSales: async () => [{ size: "Small", weeks: 1, orders: 2, revenue: 987654 }],
  getProductStats: async () => ({ totalSelections: 4 }),
  getPickers: async () => ({ pickers: 1, customers: 2 }),
  getTopDishes: async () => [{ dish: "Dal", plan: "Veg", category: null, n: 4 }],
  dietOrder: () => 0,
  tierOrder: () => 0,
}));
vi.mock("@/lib/analytics/metrics/money", () => ({ revenueTotals }));
vi.mock("@/lib/settings", () => ({ getMoneyFormatter: async () => (n: number) => `$${n}` }));

const data = await import("@/lib/analytics/pages/products.page-data");
const scope = { orgIds: "all", visible: "all", fromMs: 0, toMs: 1, tz: "America/Toronto", plans: [], mealSizes: [], zones: [], extra: {} } as never;

const everything = async (finance: boolean) => {
  const s = data.productsSources(scope, finance);
  return JSON.stringify(
    await Promise.all([
      data.productsContext(s),
      data.productsStats(s),
      data.productsSizes(s),
      data.productsTiers(s),
      data.productsTierByDiet(s),
      data.productsAddons(s),
      data.productsLengths(s),
      data.productsSales(s),
      data.productsDishes(s),
    ]),
  );
};

beforeEach(() => vi.clearAllMocks());

describe("product analytics money", () => {
  it("is neither sent nor queried without finance:read", async () => {
    expect(await everything(false)).not.toMatch(/987,?654/);
    for (const query of [getPaidByTier, getPaidByTierAndDiet, getAddonSales, revenueTotals]) expect(query).not.toHaveBeenCalled();
  });

  it("is there with finance:read", async () => {
    expect(await everything(true)).toContain("987654");
  });
});
