import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { sql } from "drizzle-orm";
import { depsFor } from "../deps";
import { open } from "../guarded.fns";
import { DEFAULT_RULES } from "../rules";
import { createSettingsService } from "../settings/service";
import { validate } from "../schemas";
import { cycleDay, DEFAULT_CYCLE_START } from "./cycle";
import { publicMenuSchema } from "./schemas";
import { createKitchenService } from "./service";

// The public site serves one kitchen.
const SITE_ORG = "gharka";

async function siteKitchen() {
  const db = depsFor(env).db;
  const [org] = await db.all<{ id: string }>(sql`SELECT id FROM organizations WHERE slug = ${SITE_ORG} LIMIT 1`);
  if (!org) return null;
  const [settings] = await db.all<{ data: string }>(sql`SELECT data FROM kitchen_settings WHERE organization_id = ${org.id} LIMIT 1`);
  const cycleStart = (settings ? (JSON.parse(settings.data) as { cycleStart?: string }).cycleStart : undefined) ?? DEFAULT_CYCLE_START;
  return { k: createKitchenService(db, org.id), cycleStart, settings: createSettingsService(db, org.id) };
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
      if (!site) return { cycleDay: 1, slots: [] };
      const day = cycleDay(data.date, site.cycleStart);
      const slots = await site.k.day(day, "M");
      return {
        cycleDay: day,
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
