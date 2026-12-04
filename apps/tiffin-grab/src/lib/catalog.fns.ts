import { createServerFn } from "@tanstack/react-start";
import { notFound } from "next/navigation";
import { z } from "zod";
import { discountsPageData, mealRulesPageData, swapRulesPageData, tiffinsPerWeekPageData } from "@/lib/catalog/catalog-rules.page-data";
import { catalogResourcePageData, trialSettingsPageData } from "@/lib/catalog/catalog.page-data";
import { deliveryChargesPageData, deliveryTypesPageData, deliveryZonesPageData } from "@/lib/services/delivery.page-data";
import { guard } from "./guarded";

// The URL's query, as plain strings (see src/search.ts).
const query = z.record(z.string(), z.string().optional());

export const loadCatalogIndex = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ catalog: ["read"] });
});

export const loadCatalogResource = createServerFn({ method: "GET" })
  .validator((raw: unknown) => z.object({ resource: z.string(), search: query }).parse(raw))
  .handler(async ({ data }) => {
    await guard({ catalog: ["read"] });
    const page = await catalogResourcePageData(data.resource, data.search);
    if (!page) notFound();
    return page;
  });

export const loadDishes = createServerFn({ method: "GET" })
  .validator((raw: unknown) => query.parse(raw))
  .handler(async ({ data }) => {
    await guard({ catalog: ["read"] });
    const [dishes, addons, categories] = await Promise.all([catalogResourcePageData("dishes", data), catalogResourcePageData("addons", data), catalogResourcePageData("dish-categories", data)]);
    return { dishes: dishes!, addons: addons!, categories: categories! };
  });

export const loadMealSizes = createServerFn({ method: "GET" })
  .validator((raw: unknown) => query.parse(raw))
  .handler(async ({ data }) => {
    await guard({ catalog: ["read"] });
    const [sizes, trial] = await Promise.all([catalogResourcePageData("meal-sizes", data), trialSettingsPageData()]);
    return { sizes: sizes!, trial };
  });

export const loadDeliverySettings = createServerFn({ method: "GET" })
  .validator((raw: unknown) => query.parse(raw))
  .handler(async ({ data }) => {
    await guard({ catalog: ["read"] });
    const [frequencies, durations, zones, types, tiffins, charges] = await Promise.all([catalogResourcePageData("delivery-frequencies", data), catalogResourcePageData("duration-packages", data), deliveryZonesPageData(), deliveryTypesPageData(), tiffinsPerWeekPageData(), deliveryChargesPageData()]);
    return { frequencies: frequencies!, durations: durations!, zones, types, tiffins, charges };
  });

export const loadCatalogDiscounts = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ catalog: ["read"] });
  return discountsPageData();
});

export const loadSwapRules = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ catalog: ["read"] });
  return swapRulesPageData();
});

export const loadMealRules = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ catalog: ["read"] });
  return mealRulesPageData();
});
