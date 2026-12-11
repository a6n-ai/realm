import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { env } from "cloudflare:workers";
import { checkCustomerOrigin } from "../auth/actor";
import { getSession } from "../auth/session";
import { depsFor } from "../deps";
import { createDeliveryOptionsService } from "../delivery-options/service";
import { open } from "../guarded.fns";
import { deliveryDates } from "../orders/schedule";
import { orderRules } from "../rules";
import { validate } from "../schemas";
import { createSettingsService } from "../settings/service";
import { siteOrgId } from "../site-org";
import { linkCustomer, linkedId, myPlans, type MyPlan, overlaps, type Profile, profileOf, saveDelivery } from "./customer";
import { deliverySchema, overlapSchema } from "./schemas";

export type Me =
  | { state: "signed_out" }
  | { state: "conflict" }
  | { state: "ok"; email: string; profile: Profile; plans: MyPlan[] };

// Who is asking comes from the session cookie only; no input names a customer.
async function current() {
  const user = await getSession(env, getRequestHeaders());
  const db = depsFor(env).db;
  const org = user && (await siteOrgId(db));
  if (!user || !org) return null;
  const link = await linkCustomer(db, org, user);
  return { user, db, org, link };
}

// POST because the first visit links the account to its record.
export const meFn = createServerFn({ method: "POST" }).handler(() =>
  open(async (): Promise<Me> => {
    checkCustomerOrigin(env, getRequestHeaders());
    const me = await current();
    if (!me || (!me.link.ok && me.link.code === "unverified")) return { state: "signed_out" };
    if (!me.link.ok) return { state: "conflict" };
    const { db, org, user } = me;
    const [profile, plans] = await Promise.all([profileOf(db, org, me.link.customerId), myPlans(db, org, me.link.customerId)]);
    return { state: "ok", email: user.email, profile, plans };
  }),
);

export const saveDeliveryFn = createServerFn({ method: "POST" })
  .validator(validate(deliverySchema))
  .handler(({ data }) =>
    open(async () => {
      checkCustomerOrigin(env, getRequestHeaders());
      const me = await current();
      if (!me?.link.ok) return { ok: false as const, code: "signed_out" as const };
      return saveDelivery(me.db, me.org, me.link.customerId, me.user.id, data);
    }),
  );

export const overlapFn = createServerFn({ method: "GET" })
  .validator(validate(overlapSchema))
  .handler(({ data }) =>
    open(async () => {
      // A GET reads the link and never makes one.
      const user = await getSession(env, getRequestHeaders());
      const db = depsFor(env).db;
      const org = user && (await siteOrgId(db));
      const customerId = org && (await linkedId(db, org, user.id));
      if (!org || !customerId) return false;
      const [rules, { frequencies }] = await Promise.all([createSettingsService(db, org).rules(), createDeliveryOptionsService(db, org).list()]);
      const weekdays = frequencies.find((f) => f.id === data.freq)?.weekdays;
      return overlaps(db, org, customerId, deliveryDates(data.start, data.days, orderRules(rules, weekdays)));
    }),
  );
