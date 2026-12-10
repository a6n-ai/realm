import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { read, refusing, WRITE } from "../guarded.fns";
import { validate } from "../schemas";
import { createDishSchema, dishPlansSchema, recipeSchema, updateDishSchema, updateMealSizeSchema } from "./schemas";
import { createCatalogService } from "./service";

const svc = (organizationId: string) => createCatalogService(depsFor(env).db, organizationId);

export const mealSizesFn = createServerFn({ method: "GET" }).handler(() =>
  read("kitchen:read", async (actor) => ({ mealSizes: await svc(actor.organizationId).mealSizes(), canEdit: actor.permissions.includes("kitchen:update") })),
);

export const catalogDishesFn = createServerFn({ method: "GET" }).handler(() =>
  read("kitchen:read", async (actor) => ({ dishes: await svc(actor.organizationId).dishes(), canEdit: actor.permissions.includes("kitchen:update") })),
);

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
