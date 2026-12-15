import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { read, refusing, WRITE } from "../guarded.fns";
import { validate } from "../schemas";
import { createMealTimeSchema, saveCostsSchema, saveMenuCycleSchema, savePickRuleSchema, updateMealTimeSchema } from "./schemas";
import { createMealTimeService } from "./service";

const svc = (organizationId: string) => createMealTimeService(depsFor(env).db, organizationId);

export const mealTimesFn = createServerFn({ method: "GET" }).handler(() =>
  read("kitchen:read", async (actor) => {
    const meals = svc(actor.organizationId);
    return { mealTimes: await meals.list(), rule: await meals.pickRule(), canEdit: actor.permissions.includes("kitchen:update") };
  }),
);

export const kitchenSettingsFn = createServerFn({ method: "GET" }).handler(() =>
  read("kitchen:read", async (actor) => ({ settings: await svc(actor.organizationId).settings(), canEdit: actor.permissions.includes("kitchen:update") })),
);

export const createMealTimeFn = createServerFn({ method: "POST" })
  .validator(validate(createMealTimeSchema))
  .handler(({ data }) => refusing(WRITE("kitchen:update"), (actor) => svc(actor.organizationId).create(data, actor)));

export const updateMealTimeFn = createServerFn({ method: "POST" })
  .validator(validate(updateMealTimeSchema))
  .handler(({ data }) => refusing(WRITE("kitchen:update"), (actor) => svc(actor.organizationId).update(data, actor)));

export const saveCostsFn = createServerFn({ method: "POST" })
  .validator(validate(saveCostsSchema))
  .handler(({ data }) => refusing(WRITE("kitchen:update"), (actor) => svc(actor.organizationId).saveCosts(data, actor)));

export const saveMenuCycleFn = createServerFn({ method: "POST" })
  .validator(validate(saveMenuCycleSchema))
  .handler(({ data }) => refusing(WRITE("kitchen:update"), (actor) => svc(actor.organizationId).saveMenuCycle(data, actor)));

export const savePickRuleFn = createServerFn({ method: "POST" })
  .validator(validate(savePickRuleSchema))
  .handler(({ data }) => refusing(WRITE("kitchen:update"), (actor) => svc(actor.organizationId).savePickRule(data, actor)));
