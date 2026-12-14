import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { read, refusing, WRITE } from "../guarded.fns";
import { validate } from "../schemas";
import { movePeriodSchema, savePeriodSchema, setPeriodActiveSchema } from "./schemas";
import { createOrderPeriodsService } from "./service";

const periods = (org: string) => createOrderPeriodsService(depsFor(env).db, org);

export const orderPeriodsFn = createServerFn({ method: "GET" }).handler(() =>
  read("settings:read", async (actor) => ({ periods: await periods(actor.organizationId).list(), canUpdate: actor.permissions.includes("settings:update") })),
);

export const savePeriodFn = createServerFn({ method: "POST" })
  .validator(validate(savePeriodSchema))
  .handler(({ data }) => refusing(WRITE("settings:update"), (actor) => periods(actor.organizationId).save(data, actor)));

export const setPeriodActiveFn = createServerFn({ method: "POST" })
  .validator(validate(setPeriodActiveSchema))
  .handler(({ data }) => refusing(WRITE("settings:update"), (actor) => periods(actor.organizationId).setActive(data, actor)));

export const movePeriodFn = createServerFn({ method: "POST" })
  .validator(validate(movePeriodSchema))
  .handler(({ data }) => refusing(WRITE("settings:update"), (actor) => periods(actor.organizationId).move(data, actor)));
