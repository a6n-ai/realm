import { createServerFn } from "@tanstack/react-start";
import { notFound } from "next/navigation";
import { z } from "zod";
import { catalogResourcePageData, trialSettingsPageData } from "@/lib/catalog/catalog.page-data";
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
