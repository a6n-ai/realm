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
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));
const catalogResourcePageData = vi.fn(async (resource: string) => (resource === "nope" ? null : { resource }));
vi.mock("@/lib/catalog/catalog.page-data", () => ({ catalogResourcePageData, trialSettingsPageData: async () => ({ value: 1 }) }));
vi.mock("@/lib/catalog/catalog-rules.page-data", () => ({
  tiffinsPerWeekPageData: async () => ({ min: 1, max: 7 }),
  discountsPageData: async () => ({}),
  swapRulesPageData: async () => ({}),
  mealRulesPageData: async () => ({}),
}));
vi.mock("@/lib/services/delivery.page-data", () => ({
  deliveryChargesPageData: async () => ({}),
  deliveryZonesPageData: async () => ({ zones: [] }),
  deliveryTypesPageData: async () => ({ types: [] }),
}));

const fns = await import("../lib/catalog.fns");
const run = (fn: unknown, data: unknown) => (fn as (args: { data: unknown }) => Promise<unknown>)({ data });

beforeEach(() => vi.clearAllMocks());

describe("catalog loaders", () => {
  it.each([
    ["loadCatalogIndex", undefined],
    ["loadCatalogResource", { resource: "plans", search: {} }],
    ["loadDishes", {}],
    ["loadMealSizes", {}],
    ["loadDeliverySettings", {}],
    ["loadCatalogDiscounts", undefined],
    ["loadSwapRules", undefined],
    ["loadMealRules", undefined],
  ] as const)("%s needs catalog:read", async (name, data) => {
    await run(fns[name], data);
    expect(guard).toHaveBeenCalledWith({ catalog: ["read"] });
  });

  it("answers not found for a resource that does not exist", async () => {
    await expect(run(fns.loadCatalogResource, { resource: "nope", search: {} })).rejects.toThrow("NOT_FOUND");
  });

  it("loads the three dish tabs with the same search", async () => {
    await run(fns.loadDishes, { q: "dal" });
    expect(catalogResourcePageData.mock.calls).toEqual([["dishes", { q: "dal" }], ["addons", { q: "dal" }], ["dish-categories", { q: "dal" }]]);
  });

  it("answers the zones and delivery types tabs", async () => {
    await expect(run(fns.loadDeliverySettings, {})).resolves.toMatchObject({ zones: { zones: [] }, types: { types: [] } });
  });

  it("sends the old add-ons link to Dishes", async () => {
    const { Route } = await import("../routes/dashboard/catalog/addons");
    expect(() => (Route.options.beforeLoad as (a: object) => unknown)({})).toThrow("REDIRECT /dashboard/catalog/dishes");
  });
});
