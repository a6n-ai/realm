import {
  addonService,
  costRateService,
  deliveryFrequencyService,
  discountService,
  foodCategoryService,
  durationPackageService,
  mealSizeService,
  planService,
} from "@/lib/catalog/catalog.service";
import { RESOURCES } from "@/lib/catalog/resource-config";
import { dishesService } from "@/lib/menu/dishes.service";
import { dishCategoriesService } from "@/lib/menu/dish-categories.service";
// Lead sources are not a catalog resource; they are managed on /dashboard/settings/lead-sources.

export const SERVICES = {
  dishes: dishesService,
  "dish-categories": dishCategoriesService,
  plans: planService,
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
