import { beforeEach, describe, expect, it, vi } from "vitest";

// A server function is its handler here: what it returns is what reaches the browser.
vi.mock("@tanstack/react-start", () => {
  const chain = { validator: () => chain, handler: (fn: unknown) => fn };
  return { createServerFn: () => chain };
});
const can = vi.fn();
vi.mock("@/lib/auth/guards", () => ({ can }));
vi.mock("../lib/guarded", () => ({ guard: vi.fn() }));
vi.mock("@/lib/settings", () => ({ getAppSettings: async () => ({ timezone: "America/Toronto" }) }));
vi.mock("@/lib/catalog/food-category-ref", () => ({ foodCategoryRef: async () => [], templateFor: async () => "tiffin" }));
vi.mock("@/lib/menu/meal-types-settings", () => ({ getMealTypes: async () => ({ tiffin: [] }) }));
vi.mock("@/lib/menu/dish-categories.service", () => ({ dishCategoriesService: { enabledCategories: async () => [] } }));
vi.mock("@/lib/menu/menu-sides.service", () => ({ menuSidesService: { sideSlots: async () => [], daySides: async () => [] } }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
const releaseProblems = vi.fn(async () => []);
const activeSizeItems = vi.fn(async () => []);
const week = { publicId: "mnw_1", weekStart: "2026-12-14", status: "draft", updatedAt: 1, foodCategory: "tiffin" };
vi.mock("@/lib/menu/menu.service", () => ({
  menuService: {
    weekWithItems: async (id: string) => (id === "mnw_1" ? { week, items: [{ publicId: "mni_1", dishId: 9, dayOfWeek: "mon", slot: "sabzi", position: 0, isDefault: true }] } : { week: undefined, items: [] }),
    activeDishes: async () => [{ id: "dsh_secretid", name: "Aloo Gobi", category: "sabzi", planId: "pln_1" }],
    dishPublicIds: async () => new Map([[9, "dsh_secretid"]]),
    listWeekMenus: async () => [],
    activePlans: async () => [],
    activeSizeItems,
    releaseProblems,
  },
}));

const { loadMenuWeek } = await import("../lib/menus.fns");
const call = (data: string) => (loadMenuWeek as unknown as (args: { data: string }) => Promise<unknown>)({ data });

beforeEach(() => vi.clearAllMocks());

describe("menu week loader", () => {
  it("gives a viewer without menu:write the dish names by day and nothing the builder needs", async () => {
    can.mockResolvedValue(false);
    const out = JSON.stringify(await call("mnw_1"));
    expect(can).toHaveBeenCalledWith({ menu: ["write"] });
    expect(out).toContain("Aloo Gobi");
    expect(out).not.toContain("dsh_secretid");
    expect(activeSizeItems).not.toHaveBeenCalled();
    expect(releaseProblems).not.toHaveBeenCalled();
  });
  it("gives an editor the builder's data", async () => {
    can.mockResolvedValue(true);
    expect(JSON.stringify(await call("mnw_1"))).toContain("dsh_secretid");
    expect(releaseProblems).toHaveBeenCalledWith("mnw_1");
  });
  it("answers not found for a week that names nothing", async () => {
    can.mockResolvedValue(true);
    await expect(call("mnw_nope")).rejects.toThrow("NOT_FOUND");
  });
});
