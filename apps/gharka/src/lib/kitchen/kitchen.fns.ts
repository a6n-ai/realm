import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { read, refusing, WRITE } from "../guarded.fns";
import { validate } from "../schemas";
import { daySchema, dishCodeSchema, editIngredientSchema, ingredientSchema, updateIngredientSchema } from "./schemas";
import { createKitchenService } from "./service";

const svc = (organizationId: string) => createKitchenService(depsFor(env).db, organizationId);

export const kitchenDayFn = createServerFn({ method: "GET" })
  .validator(validate(daySchema))
  .handler(({ data }) =>
    read("kitchen:read", async (actor) => {
      const k = svc(actor.organizationId);
      return { plans: await k.plans(), slots: await k.day(data.day, data.tier) };
    }),
  );

export const kitchenDishFn = createServerFn({ method: "GET" })
  .validator(validate(dishCodeSchema))
  .handler(({ data }) =>
    read("kitchen:read", async (actor) => {
      const k = svc(actor.organizationId);
      return { plans: await k.plans(), dish: await k.dish(data.code, data.tier), canEdit: actor.permissions.includes("kitchen:update") };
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
