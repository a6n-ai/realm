import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { createCatalogService } from "../catalog/service";
import { createOrderPeriodsService } from "../delivery-options/service";
import { depsFor } from "../deps";
import { read, refusing, WRITE } from "../guarded.fns";
import { validate } from "../schemas";
import { saveCapSchema, saveDiscountSchema } from "./schemas";
import { createDiscountService } from "./service";

const svc = (org: string) => createDiscountService(depsFor(env).db, org);

export const discountsFn = createServerFn({ method: "GET" }).handler(() =>
  read("discount:read", async (actor) => {
    const { db } = depsFor(env);
    const [rows, cap, periods, mealSizes] = await Promise.all([
      svc(actor.organizationId).list(),
      svc(actor.organizationId).cap(),
      createOrderPeriodsService(db, actor.organizationId).list(),
      createCatalogService(db, actor.organizationId).mealSizes(),
    ]);
    return {
      rows,
      cap,
      periods: periods.map((p) => ({ id: p.id, name: p.label })),
      mealSizes: mealSizes.map((m) => ({ id: m.id, name: `${m.planName} · ${m.name}` })),
      canUpdate: actor.permissions.includes("discount:update"),
    };
  }),
);

export const saveDiscountFn = createServerFn({ method: "POST" })
  .validator(validate(saveDiscountSchema))
  .handler(({ data }) => refusing(WRITE("discount:update"), (actor) => svc(actor.organizationId).save(data, actor)));

export const saveCapFn = createServerFn({ method: "POST" })
  .validator(validate(saveCapSchema))
  .handler(({ data }) => refusing(WRITE("discount:update"), async (actor) => (await svc(actor.organizationId).saveCap(data, actor), { ok: true as const })));
