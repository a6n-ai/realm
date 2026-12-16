import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { read, refusing, WRITE } from "../guarded.fns";
import { categoryOptions } from "../kitchen/service";
import { menuCycle } from "../kitchen/settings";
import { startWindow, toIso } from "../plan-builder";
import { createMealTimeService } from "../meal-times/service";
import { createPortionSizeService } from "../portion-sizes/service";
import { validate } from "../schemas";
import { createSettingsService } from "../settings/service";
import {
  createDishSchema,
  createMealSizeSchema,
  dishPlansSchema,
  recipeSchema,
  recipeSourceSchema,
  setActiveSchema,
  createCategorySchema, updateCategorySchema,
  updateDishSchema,
  updateMealSizeSchema,
  updatePlanSchema,
  createPlanSchema,
  deletePlanSchema,
} from "./schemas";
import { createOrderService } from "../orders/service";
import { planSale } from "./plan-sale";
import { createCatalogService } from "./service";

const svc = (organizationId: string) => createCatalogService(depsFor(env).db, organizationId);

export const mealSizesFn = createServerFn({ method: "GET" }).handler(() =>
  read("kitchen:read", async (actor) => {
    const s = svc(actor.organizationId);
    return { mealSizes: await s.mealSizes(), ...(await s.mealSizeOptions()), canEdit: actor.permissions.includes("kitchen:update") };
  }),
);

export const catalogDishesFn = createServerFn({ method: "GET" }).handler(() =>
  read("kitchen:read", async (actor) => {
    const s = svc(actor.organizationId);
    const { db } = depsFor(env);
    const [{ cycleStart, menuCycleDays }, rules] = await Promise.all([menuCycle(db, actor.organizationId), createSettingsService(db, actor.organizationId).rules()]);
    return {
      cycle: { start: cycleStart, days: menuCycleDays, today: toIso(startWindow(new Date(), rules).today) },
      dishes: await s.dishes(),
      categories: await s.categories(),
      options: await categoryOptions(depsFor(env).db, actor.organizationId),
      mealTimes: (await createMealTimeService(depsFor(env).db, actor.organizationId).list()).map(({ id, label, active }) => ({ id, label, active })),
      canEdit: actor.permissions.includes("kitchen:update"),
    };
  }),
);

export const catalogPlansFn = createServerFn({ method: "GET" }).handler(() =>
  read("kitchen:read", async (actor) => {
    const [plans, sellable, dishless] = await Promise.all([svc(actor.organizationId).staffPlans(), createOrderService(depsFor(env).db, actor.organizationId).mealSizes(), svc(actor.organizationId).dishless()]);
    const times = await createMealTimeService(depsFor(env).db, actor.organizationId).list();
    const warnings = await svc(actor.organizationId).saleWarnings(new Set(sellable.map((m) => m.id)));
    return { plans: plans.map((p) => ({ ...p, sale: planSale(p, sellable.filter((m) => m.planKey === p.key).length, dishless.get(p.id), warnings.get(p.id)) })), mealTimes: times.map(({ id, label, active }) => ({ id, label, active })), categories: await svc(actor.organizationId).categories(), sizes: await createPortionSizeService(depsFor(env).db, actor.organizationId).list(), canEdit: actor.permissions.includes("kitchen:update") };
  }),
);

export const setActiveFn = createServerFn({ method: "POST" })
  .validator(validate(setActiveSchema))
  .handler(({ data }) => refusing(WRITE("kitchen:update"), (actor) => svc(actor.organizationId).setActive(data, actor)));

export const deletePlanFn = createServerFn({ method: "POST" })
  .validator(validate(deletePlanSchema))
  .handler(({ data }) => refusing(WRITE("kitchen:update"), (actor) => svc(actor.organizationId).deletePlan(data.id, actor)));

export const updatePlanFn = createServerFn({ method: "POST" })
  .validator(validate(updatePlanSchema))
  .handler(({ data }) => refusing(WRITE("kitchen:update"), (actor) => svc(actor.organizationId).updatePlan(data, actor)));

export const createPlanFn = createServerFn({ method: "POST" })
  .validator(validate(createPlanSchema))
  .handler(({ data }) => refusing(WRITE("kitchen:update"), (actor) => svc(actor.organizationId).createPlan(data, actor)));

export const createCategoryFn = createServerFn({ method: "POST" })
  .validator(validate(createCategorySchema))
  .handler(({ data }) => refusing(WRITE("kitchen:update"), (actor) => svc(actor.organizationId).createCategory(data, actor)));

export const updateCategoryFn = createServerFn({ method: "POST" })
  .validator(validate(updateCategorySchema))
  .handler(({ data }) => refusing(WRITE("kitchen:update"), (actor) => svc(actor.organizationId).updateCategory(data, actor)));

export const createMealSizeFn = createServerFn({ method: "POST" })
  .validator(validate(createMealSizeSchema))
  .handler(({ data }) => refusing(WRITE("kitchen:update"), (actor) => svc(actor.organizationId).createMealSize(data, actor)));

export const updateMealSizeFn = createServerFn({ method: "POST" })
  .validator(validate(updateMealSizeSchema))
  .handler(({ data }) => refusing(WRITE("kitchen:update"), (actor) => svc(actor.organizationId).updateMealSize(data, actor)));

export const createDishFn = createServerFn({ method: "POST" })
  .validator(validate(createDishSchema))
  .handler(({ data }) => refusing(WRITE("kitchen:update"), (actor) => svc(actor.organizationId).createDish(data, actor)));

export const updateDishFn = createServerFn({ method: "POST" })
  .validator(validate(updateDishSchema))
  .handler(({ data }) => refusing(WRITE("kitchen:update"), (actor) => svc(actor.organizationId).updateDish(data, actor)));

export const setDishPlansFn = createServerFn({ method: "POST" })
  .validator(validate(dishPlansSchema))
  .handler(({ data }) => refusing(WRITE("kitchen:update"), (actor) => svc(actor.organizationId).setDishPlans(data, actor)));

export const saveRecipeFn = createServerFn({ method: "POST" })
  .validator(validate(recipeSchema))
  .handler(({ data }) => refusing(WRITE("kitchen:update"), (actor) => svc(actor.organizationId).saveRecipe(data, actor)));

export const recipeDishesFn = createServerFn({ method: "GET" }).handler(() => read("kitchen:read", (actor) => svc(actor.organizationId).recipeDishes()));

export const recipeSourceFn = createServerFn({ method: "GET" })
  .validator(validate(recipeSourceSchema))
  .handler(({ data }) => read("kitchen:read", (actor) => svc(actor.organizationId).recipeSource(data)));
