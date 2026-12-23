import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { open, read, refusing, WRITE } from "../guarded.fns";
import { startWindow, toIso } from "../plan-builder";
import { validate } from "../schemas";
import { createSettingsService } from "../settings/service";
import { siteOrgId } from "../site-org";
import { promotionStatus } from "./live";
import { toPublicPromos, PROMOS_NONE } from "./public";
import { savePromotionSchema, setPromotionActiveSchema } from "./schemas";
import { createPromotionService } from "./service";

const today = async (org: string) => toIso(startWindow(new Date(), await createSettingsService(depsFor(env).db, org).rules()).today);
const svc = (org: string) => createPromotionService(depsFor(env).db, org);

export const promotionsFn = createServerFn({ method: "GET" }).handler(() =>
  read("settings:read", async (actor) => {
    const [rows, day] = await Promise.all([svc(actor.organizationId).list(), today(actor.organizationId)]);
    return {
      today: day,
      rows: rows.map((p) => ({ ...p, status: promotionStatus(p, day) })),
      canUpdate: actor.permissions.includes("settings:update"),
    };
  }),
);

export const savePromotionFn = createServerFn({ method: "POST" })
  .validator(validate(savePromotionSchema))
  .handler(({ data }) => refusing(WRITE("settings:update"), (actor) => svc(actor.organizationId).save(data, actor)));

export const setPromotionActiveFn = createServerFn({ method: "POST" })
  .validator(validate(setPromotionActiveSchema))
  .handler(({ data }) => refusing(WRITE("settings:update"), (actor) => svc(actor.organizationId).setActive(data.id, data.active, actor)));

// Every public page renders this, so a failure reads as "no promotions" instead of taking the page down.
export const publicPromosFn = createServerFn({ method: "GET" }).handler(() =>
  open(async () => {
    try {
      const org = await siteOrgId(depsFor(env).db);
      if (!org) return PROMOS_NONE;
      return toPublicPromos(await svc(org).live(await today(org)));
    } catch (err) {
      console.error("public promotions", err);
      return PROMOS_NONE;
    }
  }),
);

