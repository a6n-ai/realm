import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { open } from "../guarded.fns";
import { DEFAULT_RULES } from "../rules";
import { validate } from "../schemas";
import { siteOrgId } from "../site-org";
import type { Offer } from "./choices";
import { publicOffer, publicPeriodPrices, publicQuote, type PeriodPrice } from "./public";
import { periodPricesSchema, quoteSchema } from "./schemas";

// No sign-in: prices and delivery days are what the public price list shows.
export const offerFn = createServerFn({ method: "GET" }).handler(() =>
  open(async (): Promise<Offer> => {
    const db = depsFor(env).db;
    const org = await siteOrgId(db);
    return org ? publicOffer(db, org) : { sizes: [], plans: [], periods: [], rules: DEFAULT_RULES, now: Date.now() };
  }),
);

export const quoteFn = createServerFn({ method: "GET" })
  .validator(validate(quoteSchema))
  .handler(({ data }) =>
    open(async () => {
      const db = depsFor(env).db;
      const org = await siteOrgId(db);
      return org ? publicQuote(db, org, data) : null;
    }),
  );

export const periodPricesFn = createServerFn({ method: "GET" })
  .validator(validate(periodPricesSchema))
  .handler(({ data }) =>
    open(async (): Promise<Record<string, PeriodPrice | null>> => {
      const db = depsFor(env).db;
      const org = await siteOrgId(db);
      return org ? publicPeriodPrices(db, org, data) : {};
    }),
  );
