import { RESOURCES } from "@/lib/catalog/resource-config";
import {
  addonService,
  costRateService,
  deliveryFrequencyService,
  discountService,
  dishCategoryResource,
  dishesService,
  durationPackageService,
  foodCategoryService,
  mealSizeService,
  mealStyleService,
  planService,
} from "@/lib/wire/catalog-admin.d1";
// Lead sources are not a catalog resource; they are managed on /dashboard/settings/lead-sources.

export const SERVICES = {
  dishes: dishesService,
  "dish-categories": dishCategoryResource,
  plans: planService,
  "meal-styles": mealStyleService,
  "meal-sizes": mealSizeService,
  "delivery-frequencies": deliveryFrequencyService,
  "duration-packages": durationPackageService,
  discounts: discountService,
  addons: addonService,
  "cost-rates": costRateService,
  "food-categories": foodCategoryService,
} as const;

export type ResourceKey = keyof typeof SERVICES;

// RESOURCES is keyed by string, so tsc cannot see a resource missing from SERVICES; this does.
export const missingServices = (): string[] => Object.keys(RESOURCES).filter((k) => !(k in SERVICES));
