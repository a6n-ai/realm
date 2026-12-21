import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { read, refusing, WRITE } from "../guarded.fns";
import { validate } from "../schemas";
import { saveCouponSchema } from "./schemas";
import { createCouponService } from "./service";

const svc = (org: string) => createCouponService(depsFor(env).db, org);

export const couponsFn = createServerFn({ method: "GET" }).handler(() =>
  read("kitchen:read", async (actor) => ({
    rows: await svc(actor.organizationId).list(),
    canUpdate: actor.permissions.includes("kitchen:update"),
  })),
);

export const saveCouponFn = createServerFn({ method: "POST" })
  .validator(validate(saveCouponSchema))
  .handler(({ data }) => refusing(WRITE("kitchen:update"), (actor) => svc(actor.organizationId).save(data, actor)));
