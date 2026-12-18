import { revenueTotals } from "@/lib/analytics/metrics/money";
import { getAddonSales, getPaidByTier, getPaidByTierAndDiet, getPickers, getProductSales, getProductStats, getSizeSales, getTopDishes } from "@/lib/analytics/products.service";
import { getMoneyFormatter } from "@/lib/wire/settings.d1";
import { productsWith } from "./products-core";

export const {
  productsSources,
  productsContext,
  productsStats,
  productsSizes,
  productsTiers,
  productsTierByDiet,
  productsAddons,
  productsLengths,
  productsSales,
  productsDishes,
} = productsWith({
  getAddonSales,
  getMoneyFormatter,
  getPaidByTier,
  getPaidByTierAndDiet,
  getPickers,
  getProductSales,
  getProductStats,
  getSizeSales,
  getTopDishes,
  revenueTotals,
});
