import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { read, refusing, WRITE } from "../guarded.fns";
import { createPortionSizeService } from "../portion-sizes/service";
import { validate } from "../schemas";
import { dishCodeSchema, editIngredientSchema, ingredientSchema, updateIngredientSchema } from "./schemas";
import { categoryOptions, createKitchenService, resolveSize } from "./service";
import { menuCycle } from "./settings";

const svc = (organizationId: string) => createKitchenService(depsFor(env).db, organizationId);

export const kitchenDishFn = createServerFn({ method: "GET" })
  .validator(validate(dishCodeSchema))
  .handler(({ data }) =>
    read("kitchen:read", async (actor) => {
      const k = svc(actor.organizationId);
      const sizes = (await createPortionSizeService(depsFor(env).db, actor.organizationId).list()).filter((s) => s.active);
      const tier = resolveSize(sizes, data.tier);
      return {
        sizes,
        tier,
        plans: await k.plans(),
        dish: await k.dish(data.code, tier),
        categories: await categoryOptions(depsFor(env).db, actor.organizationId),
        cycleDays: (await menuCycle(depsFor(env).db, actor.organizationId)).menuCycleDays,
        canEdit: actor.permissions.includes("kitchen:update"),
      };
    }),
  );

export const ingredientsFn = createServerFn({ method: "GET" }).handler(() =>
  read("kitchen:read", async (actor) => ({
    ingredients: await svc(actor.organizationId).ingredients(),
    canEdit: actor.permissions.includes("kitchen:update"),
  })),
);

export const plansFn = createServerFn({ method: "GET" }).handler(() => read("kitchen:read", async (actor) => svc(actor.organizationId).plans()));

export const updateIngredientFn = createServerFn({ method: "POST" })
  .validator(validate(updateIngredientSchema))
  .handler(({ data }) => refusing(WRITE("kitchen:update"), (actor) => svc(actor.organizationId).updateIngredient(data, actor)));

export const createIngredientFn = createServerFn({ method: "POST" })
  .validator(validate(ingredientSchema))
  .handler(({ data }) => refusing(WRITE("kitchen:update"), (actor) => svc(actor.organizationId).createIngredient(data, actor)));

export const editIngredientFn = createServerFn({ method: "POST" })
  .validator(validate(editIngredientSchema))
  .handler(({ data }) => refusing(WRITE("kitchen:update"), (actor) => svc(actor.organizationId).editIngredient(data, actor)));
