import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import type { CrmDb } from "../../db/client";
import { depsFor } from "../deps";
import { open } from "../guarded.fns";
import { validate } from "../schemas";
import { siteOrgId } from "../site-org";
import { browseDishes, byCategory, type Section } from "./dish-search";
import { publicDish, publicDishes, publicPlans, type PublicDish, type PublicPlan } from "./public";
import { dishSearchSchema, publicSlugSchema } from "./schemas";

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

type Named = { key: string; label: string };
export type DishPage = { plans: { key: string; name: string }[]; meals: Named[]; all: number; total: number; page: number; pages: number; overview: boolean; sections: Section<DishRow>[] };

export const dishListFn = createServerFn({ method: "GET" })
  .validator(validate(dishSearchSchema))
  .handler(({ data }) =>
    forSite<DishPage>({ plans: [], meals: [], all: 0, total: 0, page: 1, pages: 1, overview: true, sections: [] }, async (db, org) => {
      const [plans, dishes] = await Promise.all([publicPlans(db, org), publicDishes(db, org)]);
      return {
        plans: plans.map(({ key, name }) => ({ key, name })),
        meals: byCategory(dishes).map(({ key, label }) => ({ key, label })),
        all: dishes.length,
        ...browseDishes(rows(dishes), data),
      };
    }),
  );

export const dishPageFn = createServerFn({ method: "GET" })
  .validator(validate(publicSlugSchema))
  .handler(({ data }) => forSite(null, (db, org) => publicDish(db, org, data.slug)));

export const planListFn = createServerFn({ method: "GET" }).handler(() => forSite<PublicPlan[]>([], (db, org) => publicPlans(db, org)));

export const planPageFn = createServerFn({ method: "GET" })
  .validator(validate(publicSlugSchema))
  .handler(({ data }) =>
    forSite<{ plan: PublicPlan; others: { key: string; name: string }[]; total: number; sections: Section<DishRow>[] } | null>(null, async (db, org) => {
      const [plans, dishes] = await Promise.all([publicPlans(db, org), publicDishes(db, org)]);
      const plan = plans.find((p) => p.key === data.slug);
      if (!plan) return null;
      const others = plans.filter((p) => p.key !== plan.key).map(({ key, name }) => ({ key, name }));
      const { total, sections } = browseDishes(rows(dishes), { plan: plan.key });
      return { plan, others, total, sections };
    }),
  );
