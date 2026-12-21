import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { open } from "../guarded.fns";
import { DEFAULT_RULES } from "../rules";
import { createMenuService } from "../menu/service";
import { createSettingsService } from "../settings/service";
import { validate } from "../schemas";
import { siteOrgId } from "../site-org";
import { publicMenuSchema } from "./schemas";
import { createKitchenService } from "./service";

async function siteKitchen() {
  const db = depsFor(env).db;
  const org = await siteOrgId(db);
  if (!org) return null;
  return { k: createKitchenService(db, org), menu: createMenuService(db, org), settings: createSettingsService(db, org) };
}

// Plans and prices: public on the price list anyway.
export const publicPlansFn = createServerFn({ method: "GET" }).handler(() =>
  open(async () => (await siteKitchen())?.k.plans() ?? []),
);

// Delivery days, cutoff and holidays: what the public date pickers run on.
export const publicRulesFn = createServerFn({ method: "GET" }).handler(() =>
  open(async () => (await siteKitchen())?.settings.rules() ?? DEFAULT_RULES),
);

// One delivery date's menu, as released for the week. Cost per dish is staff data, so only nutrition leaves the server.
// A week that is not released shows nothing: customers get no dish from it either.
export const publicMenuFn = createServerFn({ method: "GET" })
  .validator(validate(publicMenuSchema))
  .handler(({ data }) =>
    open(async () => {
      const site = await siteKitchen();
      const meals = site && (await site.menu.publicDay(data.date));
      if (!site || !meals) return { slots: [] };
      const dishes = await site.k.dishesById(meals.flatMap((m) => m.dishIds));
      return {
        slots: meals.map((m) => ({
          key: m.key,
          label: m.label,
          dishes: m.dishIds.flatMap((id) => {
            const d = dishes.get(id);
            if (!d) return [];
            // A plan with no recipe for the dish totals 0, and a customer on it is not served the dish.
            const byPlan = Object.fromEntries(Object.entries(d.byPlan).filter(([, t]) => t.kcal > 0).map(([p, t]) => [p, { kcal: t.kcal, protein: t.protein }]));
            return [{ code: d.code, option: d.option, name: d.name, veg: d.veg, region: d.region, description: d.description, byPlan }];
          }),
        })),
      };
    }),
  );
