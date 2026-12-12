import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { open } from "../guarded.fns";
import { DEFAULT_RULES } from "../rules";
import { createSettingsService } from "../settings/service";
import { validate } from "../schemas";
import { siteOrgId } from "../site-org";
import { CYCLE_DAYS, cycleDay } from "./cycle";
import { publicMenuSchema } from "./schemas";
import { createKitchenService } from "./service";
import { menuCycle } from "./settings";

async function siteKitchen() {
  const db = depsFor(env).db;
  const org = await siteOrgId(db);
  if (!org) return null;
  return { k: createKitchenService(db, org), cycle: await menuCycle(db, org), settings: createSettingsService(db, org) };
}

// Plans and prices: public on the price list anyway.
export const publicPlansFn = createServerFn({ method: "GET" }).handler(() =>
  open(async () => (await siteKitchen())?.k.plans() ?? []),
);

// Delivery days, cutoff and holidays: what the public date pickers run on.
export const publicRulesFn = createServerFn({ method: "GET" }).handler(() =>
  open(async () => (await siteKitchen())?.settings.rules() ?? DEFAULT_RULES),
);

// One delivery date's menu. Cost per dish is staff data, so only nutrition leaves the server.
export const publicMenuFn = createServerFn({ method: "GET" })
  .validator(validate(publicMenuSchema))
  .handler(({ data }) =>
    open(async () => {
      const site = await siteKitchen();
      if (!site) return { cycleDay: 1, cycleDays: CYCLE_DAYS, slots: [] };
      const day = cycleDay(data.date, site.cycle.cycleStart, site.cycle.menuCycleDays);
      const slots = await site.k.day(day, "M");
      return {
        cycleDay: day,
        cycleDays: site.cycle.menuCycleDays,
        slots: slots.map((s) => ({
          ...s,
          dishes: s.dishes.map(({ id: _id, byPlan, ...d }) => ({
            ...d,
            byPlan: Object.fromEntries(Object.entries(byPlan).map(([p, t]) => [p, { kcal: t.kcal, protein: t.protein }])),
          })),
        })),
      };
    }),
  );
