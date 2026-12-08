import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { read, refusing, WRITE } from "../guarded.fns";
import { validate } from "../schemas";
import { saveDiscountSchema } from "./schemas";
import { createDiscountService } from "./service";

const svc = (org: string) => createDiscountService(depsFor(env).db, org);

export const discountsFn = createServerFn({ method: "GET" }).handler(() =>
  read("discount:read", async (actor) => ({ rows: await svc(actor.organizationId).list(), canUpdate: actor.permissions.includes("discount:update") })),
);

export const saveDiscountFn = createServerFn({ method: "POST" })
  .validator(validate(saveDiscountSchema))
  .handler(({ data }) => refusing(WRITE("discount:update"), (actor) => svc(actor.organizationId).save(data, actor)));
