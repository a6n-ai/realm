import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { read, refusing, WRITE } from "../guarded.fns";
import { validate } from "../schemas";
import { saveDurationSchema, saveFrequencySchema, setOptionActiveSchema } from "./schemas";
import { createDeliveryOptionsService } from "./service";

const svc = (org: string) => createDeliveryOptionsService(depsFor(env).db, org);

export const deliveryOptionsFn = createServerFn({ method: "GET" }).handler(() =>
  read("settings:read", async (actor) => ({ ...(await svc(actor.organizationId).list()), canUpdate: actor.permissions.includes("settings:update") })),
);

export const saveFrequencyFn = createServerFn({ method: "POST" })
  .validator(validate(saveFrequencySchema))
  .handler(({ data }) => refusing(WRITE("settings:update"), (actor) => svc(actor.organizationId).saveFrequency(data, actor)));

export const saveDurationFn = createServerFn({ method: "POST" })
  .validator(validate(saveDurationSchema))
  .handler(({ data }) => refusing(WRITE("settings:update"), (actor) => svc(actor.organizationId).saveDuration(data, actor)));

export const setOptionActiveFn = createServerFn({ method: "POST" })
  .validator(validate(setOptionActiveSchema))
  .handler(({ data }) => refusing(WRITE("settings:update"), (actor) => svc(actor.organizationId).setActive(data, actor)));
