import { createServerFn } from "@tanstack/react-start";
import { discountsPageData } from "@/lib/catalog/discounts.page-data";
import { editDiscountPageData, newDiscountPageData } from "@/lib/catalog/discount-form.page-data";
import { guard } from "./guarded";

export const loadCatalogDiscounts = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ discount: ["read"] });
  return discountsPageData();
});

export const loadNewDiscount = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ discount: ["create"] });
  return newDiscountPageData();
});

export const loadEditDiscount = createServerFn({ method: "GET" })
  .validator((raw: unknown) => {
    if (typeof raw !== "string" || raw.length > 64) throw new Error("Bad request");
    return raw;
  })
  .handler(async ({ data }) => {
    await guard({ discount: ["update"] });
    return editDiscountPageData(data);
  });
