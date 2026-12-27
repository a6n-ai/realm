// The catalog admin's create / update / delete services as the generic resource editor calls them, bound to the signed-in staff member's
// clients, the Worker's D1 database and the caches a catalog write makes stale.
import { db } from "@/db/d1/client";
import * as cat from "@/lib/catalog/catalog.service.d1";
import { invalidateCatalogSnapshot } from "@/lib/catalog/load.d1";
import { evictPublicPagesD1 } from "@/lib/landing/public-cache.d1";
import { recordAuditD1 } from "@/lib/identity/audit.d1";
import * as dc from "@/lib/menu/dish-categories.d1";
import * as dishes from "@/lib/menu/dishes.service.d1";
import { currentUserId } from "@/lib/services/session-user.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { filterOptionsCache } from "@/lib/list/filter-options-cache";
import { visible } from "./viewer.d1";

type Values = Record<string, unknown>;
type Audit = NonNullable<cat.CatalogEffects["audit"]>;

async function fx(): Promise<cat.CatalogEffects> {
  const actorId = await currentUserId();
  return {
    actorId,
    audit: (async (e: Parameters<Audit>[0]) => recordAuditD1(db, { ...e, createdBy: actorId })) as Audit,
    evictDerived: async () => {
      await invalidateCatalogSnapshot();
      await filterOptionsCache.evictAll();
      await evictPublicPagesD1(db);
    },
    evictMealSize: async () => {
      await invalidateCatalogSnapshot();
    },
  };
}

/** The same three calls for every catalog resource: the generic editor does not care which table it writes. */
const resource = (create: (v: Visible, x: Values, f: cat.CatalogEffects) => Promise<unknown>, update: (v: Visible, id: string, x: Values, f: cat.CatalogEffects) => Promise<unknown>, remove: (v: Visible, id: string, f: cat.CatalogEffects) => Promise<unknown>) => ({
  create: async (values: Values) => create(await visible(), values, await fx()),
  update: async (id: string, patch: Values) => update(await visible(), id, patch, await fx()),
  delete: async (id: string) => remove(await visible(), id, await fx()),
});
type Visible = Awaited<ReturnType<typeof visible>>;

const timezone = async () => (await getAppSettingsD1(db)).timezone;

export const planService = resource((v, x, f) => cat.createPlan(db, v, x, f), (v, id, x, f) => cat.updatePlan(db, v, id, x, f), (v, id, f) => cat.deletePlan(db, v, id, f));
export const deliveryFrequencyService = resource((v, x, f) => cat.createDeliveryFrequency(db, v, x, f), (v, id, x, f) => cat.updateDeliveryFrequency(db, v, id, x, f), (v, id, f) => cat.deleteDeliveryFrequency(db, v, id, f));
export const durationPackageService = resource((v, x, f) => cat.createDurationPackage(db, v, x, f), (v, id, x, f) => cat.updateDurationPackage(db, v, id, x, f), (v, id, f) => cat.deleteDurationPackage(db, v, id, f));
export const foodCategoryService = resource((v, x, f) => cat.createFoodCategory(db, v, x, f), (v, id, x, f) => cat.updateFoodCategory(db, v, id, x, f), (v, id, f) => cat.deleteFoodCategory(db, v, id, f));
export const mealStyleService = resource((v, x, f) => cat.createMealStyle(db, v, x, f), (v, id, x, f) => cat.updateMealStyle(db, v, id, x, f), (v, id, f) => cat.deleteMealStyle(db, v, id, f));
export const mealSizeService = resource((v, x, f) => cat.createMealSize(db, v, x, f), (v, id, x, f) => cat.updateMealSize(db, v, id, x, f), (v, id, f) => cat.deleteMealSize(db, v, id, f));
export const addonService = resource((v, x, f) => cat.createAddon(db, v, x, f), (v, id, x, f) => cat.updateAddon(db, v, id, x, f), (v, id, f) => cat.deleteAddon(db, v, id, f));
export const costRateService = resource((v, x, f) => cat.createCostRate(db, v, x, f), (v, id, x, f) => cat.updateCostRate(db, v, id, x, f), (v, id, f) => cat.deleteCostRate(db, v, id, f));
export const discountService = resource(
  async (v, x, f) => cat.createDiscount(db, v, x, await timezone(), f),
  async (v, id, x, f) => cat.updateDiscount(db, v, id, x, await timezone(), f),
  async (v, id, f) => cat.deleteDiscount(db, v, id, await timezone(), f),
);

// Dishes and dish categories are global: no client scope, so the visible clients are not asked.
export const dishesService = {
  create: async (values: Values) => dishes.createDish(db, values, await fx()),
  update: async (id: string, patch: Values) => dishes.updateDish(db, id, patch, await fx()),
  delete: async (id: string) => dishes.deleteDish(db, id, await fx()),
};
export const dishCategoryResource = {
  create: async (values: Values) => dc.createDishCategory(db, values, await fx()),
  update: async (id: string, patch: Values) => dc.updateDishCategory(db, id, patch, await fx()),
  delete: async (id: string) => dc.deleteDishCategory(db, id, await fx()),
};

// Delivery: zones, types, charge rules and address tags, with the acting staff member and the audit trail bound per call.
import { createDeliveryServiceD1 } from "@/lib/services/delivery.service.d1";
export type { DeliveryChargeRuleInput, DeliveryStrategyGroupInput } from "@/lib/services/delivery.service.d1";
export const deliveryService = new Proxy({} as ReturnType<typeof createDeliveryServiceD1>, {
  get: (_t, key) => async (...args: unknown[]) => {
    const actorId = await currentUserId();
    const svc = createDeliveryServiceD1(db, { actorId, audit: (async (e: Parameters<Audit>[0]) => recordAuditD1(db, { ...e, createdBy: actorId })) as Audit });
    return (svc as unknown as Record<string, (...a: unknown[]) => unknown>)[key as string]!(...args);
  },
});
export { evictPublicPagesD1 as evictPublicPagesFor } from "@/lib/landing/public-cache.d1";
