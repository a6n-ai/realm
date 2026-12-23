import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { env } from "cloudflare:workers";
import { checkCustomerOrigin } from "../auth/actor";
import { getSession } from "../auth/session";
import { depsFor } from "../deps";
import { open, read, refusing, WRITE } from "../guarded.fns";
import { validate } from "../schemas";
import { siteOrgId } from "../site-org";
import { currentCustomer } from "../subscribe/current";
import { linkedId } from "../subscribe/customer";
import { coinListSchema, coinSettingsSchema, customerCoinsSchema, giveCoinsSchema, myUsableCoinsSchema, referralOfferSchema } from "./schemas";
import { createCoinService, type UsableCoins } from "./service";

const svc = (org: string) => createCoinService(depsFor(env).db, org);

export const coinLedgerFn = createServerFn({ method: "GET" })
  .validator(validate(coinListSchema))
  .handler(({ data }) => read("wallet:read", (actor) => svc(actor.organizationId).ledger(data, actor.permissions)));

export const coinBalancesFn = createServerFn({ method: "GET" })
  .validator(validate(coinListSchema))
  .handler(({ data }) => read("wallet:read", (actor) => svc(actor.organizationId).balances(data, actor.permissions)));

export const referralListFn = createServerFn({ method: "GET" })
  .validator(validate(coinListSchema))
  .handler(({ data }) => read("wallet:read", (actor) => svc(actor.organizationId).referrals(data)));

export const coinSettingsFn = createServerFn({ method: "GET" }).handler(() =>
  read("wallet:read", async (actor) => ({
    ...(await svc(actor.organizationId).settings()),
    canGive: actor.permissions.includes("wallet:adjust"),
    canSave: actor.permissions.includes("settings:update"),
  })),
);

export const giveCoinsFn = createServerFn({ method: "POST" })
  .validator(validate(giveCoinsSchema))
  .handler(({ data }) => refusing(WRITE("wallet:adjust"), (actor) => svc(actor.organizationId).give(data, actor)));

export const saveCoinSettingsFn = createServerFn({ method: "POST" })
  .validator(validate(coinSettingsSchema))
  .handler(({ data }) =>
    refusing(WRITE("settings:update"), async (actor) => {
      await svc(actor.organizationId).saveSettings(data, actor);
      return { ok: true as const };
    }),
  );

export const customerCoinsFn = createServerFn({ method: "GET" })
  .validator(validate(customerCoinsSchema))
  .handler(({ data }) =>
    read("order:create", async (actor) => {
      const found = await svc(actor.organizationId).forSubtotal(data.customerId, data.subtotalAed);
      // The full balance needs wallet:read; placing an order only needs what it may use.
      return actor.permissions.includes("wallet:read") ? found : { ...found, balance: found.usable };
    }),
  );

// POST because it makes the share code, and links the account on a first visit.
export const myCoinsFn = createServerFn({ method: "POST" }).handler(() =>
  open(async () => {
    checkCustomerOrigin(env, getRequestHeaders());
    const me = await currentCustomer(env, getRequestHeaders());
    return me?.link.ok ? svc(me.org).mine(me.link.customerId) : null;
  }),
);

export const myUsableCoinsFn = createServerFn({ method: "GET" })
  .validator(validate(myUsableCoinsSchema))
  .handler(({ data }) =>
    open(async (): Promise<UsableCoins> => {
      // A GET reads the link and never makes one.
      const user = await getSession(env, getRequestHeaders());
      const db = depsFor(env).db;
      const org = user && (await siteOrgId(db));
      const customerId = org && (await linkedId(db, org, user.id));
      return org && customerId ? svc(org).forSubtotal(customerId, data.subtotalAed) : { balance: 0, usable: 0, discountAed: 0, earnCoins: 0, earnAed: 0 };
    }),
  );

export const referralOfferFn = createServerFn({ method: "GET" })
  .validator(validate(referralOfferSchema))
  .handler(({ data }) =>
    open(async () => {
      const org = await siteOrgId(depsFor(env).db);
      return org ? svc(org).offer(data.code) : null;
    }),
  );
