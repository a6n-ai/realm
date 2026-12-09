import { createServerFn } from "@tanstack/react-start";
import { discountsPageData } from "@/lib/catalog/discounts.page-data";
import { guard } from "./guarded";

export const loadCatalogDiscounts = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ discount: ["read"] });
  return discountsPageData();
});
