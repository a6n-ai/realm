import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import type { CrmDb } from "../../db/client";
import { depsFor } from "../deps";
import { open } from "../guarded.fns";
import { validate } from "../schemas";
import { siteOrgId } from "../site-org";
import { publicDish, publicDishes, publicPlans, type PublicDish, type PublicPlan } from "./public";
import { publicSlugSchema } from "./schemas";

// No sign-in: the catalogue pages are public. `public.ts` picks every field that leaves.
const forSite = <T>(empty: T, fn: (db: CrmDb, org: string) => Promise<T>) =>
  open(async () => {
    const db = depsFor(env).db;
    const org = await siteOrgId(db);
    return org ? fn(db, org) : empty;
  });

export type DishRow = Omit<PublicDish, "description">;
// The list never shows descriptions, so they stay off the wire.
const rows = (dishes: PublicDish[]): DishRow[] => dishes.map(({ description: _, ...d }) => d);

export const dishListFn = createServerFn({ method: "GET" }).handler(() =>
  forSite<{ plans: { key: string; name: string }[]; dishes: DishRow[] }>({ plans: [], dishes: [] }, async (db, org) => {
    const [plans, dishes] = await Promise.all([publicPlans(db, org), publicDishes(db, org)]);
    return { plans: plans.map(({ key, name }) => ({ key, name })), dishes: rows(dishes) };
  }),
);

export const dishPageFn = createServerFn({ method: "GET" })
  .validator(validate(publicSlugSchema))
  .handler(({ data }) => forSite(null, (db, org) => publicDish(db, org, data.slug)));

export const planListFn = createServerFn({ method: "GET" }).handler(() => forSite<PublicPlan[]>([], (db, org) => publicPlans(db, org)));

export const planPageFn = createServerFn({ method: "GET" })
  .validator(validate(publicSlugSchema))
  .handler(({ data }) =>
    forSite<{ plan: PublicPlan; others: { key: string; name: string }[]; dishes: DishRow[] } | null>(null, async (db, org) => {
      const [plans, dishes] = await Promise.all([publicPlans(db, org), publicDishes(db, org)]);
      const plan = plans.find((p) => p.key === data.slug);
      if (!plan) return null;
      const others = plans.filter((p) => p.key !== plan.key).map(({ key, name }) => ({ key, name }));
      return { plan, others, dishes: rows(dishes.filter((d) => d.planKeys.includes(plan.key))) };
    }),
  );
