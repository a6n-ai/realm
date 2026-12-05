import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/settings", () => ({ getAppSettings: async () => ({ timezone: "America/Toronto" }) }));
const week = { weekStart: "2026-12-07", items: [] };
const browsePublishedWeek = vi.fn(async (): Promise<unknown> => ({ week, scope: "this", scopes: ["this", "next"] }));
vi.mock("@/lib/menu/browse-published-week", () => ({ browsePublishedWeek }));
vi.mock("@/lib/menu/customer-week", () => ({
  buildCustomerWeek: () => [{ date: "2026-12-07", groups: [], mine: null, cutoffAt: null }],
  dietLegend: () => [], foldPicks: () => new Map(), initialDay: () => "2026-12-07", planOf: () => null, popularSince: () => "2026-11-01", weekEnd: () => "2026-12-13",
}));
vi.mock("@/lib/menu/menu.service", () => ({ menuService: { dishPickCounts: async () => [] } }));
const myDeliveries = vi.fn(async () => [{ id: 9n, userNote: "row" }]);
vi.mock("@/lib/deliveries/customer-deliveries.service", () => ({ myDeliveries }));
const customerFoodCategory = vi.fn(async () => "veg");
vi.mock("@/lib/mode/customer-modes", () => ({ customerFoodCategory }));

const { menuPageData } = await import("../menu.page-data");

beforeEach(() => vi.clearAllMocks());

describe("menuPageData", () => {
  it("reads the given user's week and keeps their delivery rows on the server", async () => {
    const data = await menuPageData(7n, "next", "tiffin");
    expect(browsePublishedWeek).toHaveBeenCalledWith(expect.any(Number), "America/Toronto", "next", "veg");
    expect(customerFoodCategory).toHaveBeenCalledWith(7n, "tiffin");
    expect(myDeliveries).toHaveBeenCalledWith(7n, "2026-12-07", "2026-12-13", "tiffin");
    expect(JSON.parse(JSON.stringify(data))).toEqual(data);
    expect(JSON.stringify(data)).not.toContain("userNote");
  });

  it("treats any other week value as this week, and reads no deliveries with nothing released", async () => {
    browsePublishedWeek.mockResolvedValueOnce({ week: null, scope: "this", scopes: [] });
    expect(await menuPageData(7n, "last", "tiffin")).toEqual({ released: false });
    expect(browsePublishedWeek).toHaveBeenCalledWith(expect.any(Number), "America/Toronto", "this", "veg");
    expect(myDeliveries).not.toHaveBeenCalled();
  });
});
