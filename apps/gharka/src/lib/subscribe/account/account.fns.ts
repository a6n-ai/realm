import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { env } from "cloudflare:workers";
import { checkCustomerOrigin } from "../../auth/actor";
import { getSession } from "../../auth/session";
import { depsFor } from "../../deps";
import { open } from "../../guarded.fns";
import { suppressionClient } from "../../notify/suppressions";
import { validate } from "../../schemas";
import { siteOrgId } from "../../site-org";
import { currentCustomer } from "../current";
import { linkedId } from "../customer";
import { lastMarketingOff, marketingState, recordMarketingOff, setMarketing } from "./marketing";
import { addressIdSchema, marketingSchema, profileSchema, saveAddressSchema } from "./schemas";
import { listAddresses, removeAddress, saveAddress, saveProfile, setDefaultAddress } from "./service";

// The customer id always comes from the session link, never from the request.
const writer = async () => {
  checkCustomerOrigin(env, getRequestHeaders());
  const me = await currentCustomer(env, getRequestHeaders());
  return me?.link.ok ? { db: me.db, org: me.org, customerId: me.link.customerId, userId: me.user.id } : null;
};
const SIGNED_OUT = { ok: false as const, code: "signed_out" as const };

// A GET reads the link and never makes one.
export const myAddressesFn = createServerFn({ method: "GET" }).handler(() =>
  open(async () => {
    const user = await getSession(env, getRequestHeaders());
    const db = depsFor(env).db;
    const org = user && (await siteOrgId(db));
    const customerId = org && (await linkedId(db, org, user.id));
    return org && customerId ? listAddresses(db, org, customerId) : [];
  }),
);

export const saveAddressFn = createServerFn({ method: "POST" })
  .validator(validate(saveAddressSchema))
  .handler(({ data }) =>
    open(async () => {
      const me = await writer();
      return me ? saveAddress(me.db, me.org, me.customerId, me.userId, data) : SIGNED_OUT;
    }),
  );

export const setDefaultAddressFn = createServerFn({ method: "POST" })
  .validator(validate(addressIdSchema))
  .handler(({ data }) =>
    open(async () => {
      const me = await writer();
      return me ? setDefaultAddress(me.db, me.org, me.customerId, me.userId, data.id) : SIGNED_OUT;
    }),
  );

export const removeAddressFn = createServerFn({ method: "POST" })
  .validator(validate(addressIdSchema))
  .handler(({ data }) =>
    open(async () => {
      const me = await writer();
      return me ? removeAddress(me.db, me.org, me.customerId, me.userId, data.id) : SIGNED_OUT;
    }),
  );

export const saveProfileFn = createServerFn({ method: "POST" })
  .validator(validate(profileSchema))
  .handler(({ data }) =>
    open(async () => {
      const me = await writer();
      return me ? saveProfile(me.db, me.org, me.customerId, me.userId, data) : SIGNED_OUT;
    }),
  );

// The mail preference belongs to a mailbox: only a verified session address may read or change it.
const mailbox = async () => {
  const user = await getSession(env, getRequestHeaders());
  const client = user?.emailVerified ? await suppressionClient(env) : null;
  if (!user || !client) return null;
  const { db } = depsFor(env);
  const org = await siteOrgId(db);
  return org ? { client, db, org, userId: user.id, email: user.email } : null;
};

/** Null when there is nothing to show: the account page must load without Relay. */
export const myMarketingFn = createServerFn({ method: "GET" }).handler(() =>
  open(async () => {
    try {
      const me = await mailbox();
      return me ? await marketingState(me.client, me.email, await lastMarketingOff(me.db, me.org, me.email)) : null;
    } catch (e) {
      console.error("marketing preference unavailable", e);
      return null;
    }
  }),
);

export const setMarketingFn = createServerFn({ method: "POST" })
  .validator(validate(marketingSchema))
  .handler(({ data }) =>
    open(async () => {
      checkCustomerOrigin(env, getRequestHeaders());
      const me = await mailbox();
      if (!me) return null;
      return setMarketing(me.client, me.email, data.on, {
        at: await lastMarketingOff(me.db, me.org, me.email),
        record: () => recordMarketingOff(me.db, me.org, me.userId, me.email),
      });
    }),
  );
