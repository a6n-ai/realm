import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { env } from "cloudflare:workers";
import { checkCustomerOrigin } from "../auth/actor";
import { getSession } from "../auth/session";
import { createCoinService } from "../coins/service";
import { depsFor } from "../deps";
import { createOrderPeriodsService } from "../delivery-options/service";
import { resolvePick } from "../order-periods/period";
import { estimateLinkSchema } from "../estimate/schemas";
import { open } from "../guarded.fns";
import { createMenuService } from "../menu/service";
import { codEnabled } from "../payments/cod";
import { deliveryDates } from "../orders/schedule";
import { orderRules } from "../rules";
import { validate } from "../schemas";
import { createSettingsService } from "../settings/service";
import { siteOrgId } from "../site-org";
import { myTicket, myTickets, openTicket, replyToMine } from "../tickets/customer";
import { customerReplySchema, openTicketSchema, ticketIdSchema } from "../tickets/schemas";
import { createTicketCategoryService, offered } from "../tickets/categories";
import { createDraftService } from "../unfinished/service";
import { currentCustomer } from "./current";
import { changeMyDay, changeMyDays, chooseMyDish, myDayMeals, linkedId, myDeliveries, myPlans, type MyPlan, overlaps, placeOrder, type Profile, profileOf, saveDelivery } from "./customer";
import { changeDaySchema, changeDaysSchema, chooseDishSchema, myDaySchema, deliverySchema, ordersDeliveriesSchema, overlapSchema, placeOrderSchema } from "./schemas";

export type Me =
  | { state: "signed_out" }
  | { state: "conflict" }
  | { state: "staff" }
  | { state: "ok"; email: string; profile: Profile; plans: MyPlan[]; cod: boolean; coins: number; slots: string[]; referrals: boolean };

const current = () => currentCustomer(env, getRequestHeaders());

// POST because the first visit links the account to its record.
export const meFn = createServerFn({ method: "POST" }).handler(() =>
  open(async (): Promise<Me> => {
    checkCustomerOrigin(env, getRequestHeaders());
    const me = await current();
    if (!me || (!me.link.ok && me.link.code === "unverified")) return { state: "signed_out" };
    if (!me.link.ok) return { state: me.link.code === "staff" ? "staff" : "conflict" };
    const { db, org, user } = me;
    const coinSvc = createCoinService(db, org);
    const [profile, plans, cod, coins, s, slots] = await Promise.all([profileOf(db, org, me.link.customerId), myPlans(db, org, me.link.customerId), codEnabled(db, org), coinSvc.balance(me.link.customerId), coinSvc.settings(), createSettingsService(db, org).deliverySlots()]);
    return { state: "ok", email: user.email, profile, plans, cod, coins, slots, referrals: s.referrerCoins > 0 || s.friendCoins > 0 };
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

// The picks only: who they belong to comes from the session link.
export const saveDraftFn = createServerFn({ method: "POST" })
  .validator(validate(estimateLinkSchema))
  .handler(({ data }) =>
    open(async () => {
      checkCustomerOrigin(env, getRequestHeaders());
      const me = await current();
      if (me?.link.ok) await createDraftService(me.db, me.org).save(me.link.customerId, data, me.user.email);
    }),
  );

export const placeOrderFn = createServerFn({ method: "POST" })
  .validator(validate(placeOrderSchema))
  .handler(({ data }) =>
    open(async () => {
      checkCustomerOrigin(env, getRequestHeaders());
      const me = await current();
      if (!me?.link.ok) return { ok: false as const, code: "signed_out" as const };
      return placeOrder(me.db, me.org, me.link.customerId, me.user, data);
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
      const [rules, periods] = await Promise.all([createSettingsService(db, org).rules(), createOrderPeriodsService(db, org).list()]);
      const sold = resolvePick(periods, data, rules);
      return sold ? overlaps(db, org, customerId, deliveryDates(data.start, sold.days, orderRules(rules, sold.codes))) : false;
    }),
  );

// A GET reads the link and never makes one; an order that is not the caller's answers null, same as one that does not exist.
export const myDeliveriesFn = createServerFn({ method: "GET" })
  .validator(validate(ordersDeliveriesSchema))
  .handler(({ data }) =>
    open(async () => {
      const user = await getSession(env, getRequestHeaders());
      const db = depsFor(env).db;
      const org = user && (await siteOrgId(db));
      const customerId = org && (await linkedId(db, org, user.id));
      if (!org || !customerId) return null;
      return myDeliveries(db, org, customerId, data.orderId);
    }),
  );

export const myDayMealsFn = createServerFn({ method: "GET" })
  .validator(validate(myDaySchema))
  .handler(({ data }) =>
    open(async () => {
      const me = await current();
      return me?.link.ok ? myDayMeals(me.db, me.org, me.link.customerId, data.orderId, data.date) : null;
    }),
  );

export const chooseMyDishFn = createServerFn({ method: "POST" })
  .validator(validate(chooseDishSchema))
  .handler(({ data }) =>
    open(async () => {
      checkCustomerOrigin(env, getRequestHeaders());
      const me = await current();
      if (!me?.link.ok) return { ok: false as const, code: "signed_out" as const };
      return chooseMyDish(me.db, me.org, me.link.customerId, me.user, data);
    }),
  );

export const myWeekMenuFn = createServerFn({ method: "POST" }).handler(() =>
  open(async () => {
    checkCustomerOrigin(env, getRequestHeaders());
    const me = await current();
    return me?.link.ok ? createMenuService(me.db, me.org).releasedWeek(me.link.customerId) : null;
  }),
);

export const changeMyDaysFn = createServerFn({ method: "POST" })
  .validator(validate(changeDaysSchema))
  .handler(({ data }) =>
    open(async () => {
      checkCustomerOrigin(env, getRequestHeaders());
      const me = await current();
      if (!me?.link.ok) return { ok: false as const, code: "signed_out" as const, done: 0 };
      return changeMyDays(me.db, me.org, me.link.customerId, me.user, data);
    }),
  );

export const changeMyDayFn = createServerFn({ method: "POST" })
  .validator(validate(changeDaySchema))
  .handler(({ data }) =>
    open(async () => {
      checkCustomerOrigin(env, getRequestHeaders());
      const me = await current();
      if (!me?.link.ok) return { ok: false as const, code: "signed_out" as const };
      return changeMyDay(me.db, me.org, me.link.customerId, me.user, data);
    }),
  );

// Support: the customer id always comes from the session link, and a ticket that is not theirs answers as if it did not exist.
const linkedOnly = async () => {
  const user = await getSession(env, getRequestHeaders());
  const db = depsFor(env).db;
  const org = user && (await siteOrgId(db));
  const customerId = org && (await linkedId(db, org, user.id));
  return org && customerId ? { db, org, customerId, user } : null;
};

/** What a customer may file a request under: the site's active categories, nothing staff-only. */
export const supportCategoriesFn = createServerFn({ method: "GET" }).handler(() =>
  open(async () => {
    const db = depsFor(env).db;
    const org = await siteOrgId(db);
    return org ? offered(await createTicketCategoryService(db, org).list()).map((c) => ({ key: c.key, name: c.name, subcategories: c.subcategories.map((s) => ({ key: s.key, name: s.name })) })) : [];
  }),
);

export const myTicketsFn = createServerFn({ method: "GET" }).handler(() =>
  open(async () => {
    const me = await linkedOnly();
    return me ? myTickets(me.db, me.org, me.customerId) : [];
  }),
);

export const myTicketFn = createServerFn({ method: "GET" })
  .validator(validate(ticketIdSchema))
  .handler(({ data }) =>
    open(async () => {
      const me = await linkedOnly();
      return me ? myTicket(me.db, me.org, me.customerId, data.id) : null;
    }),
  );

export const openTicketFn = createServerFn({ method: "POST" })
  .validator(validate(openTicketSchema))
  .handler(({ data }) =>
    open(async () => {
      checkCustomerOrigin(env, getRequestHeaders());
      const me = await linkedOnly();
      if (!me) return { ok: false as const, code: "signed_out" as const };
      return openTicket(me.db, me.org, me.customerId, me.user.id, data);
    }),
  );

export const replyTicketFn = createServerFn({ method: "POST" })
  .validator(validate(customerReplySchema))
  .handler(({ data }) =>
    open(async () => {
      checkCustomerOrigin(env, getRequestHeaders());
      const me = await linkedOnly();
      if (!me) return { ok: false as const, code: "signed_out" as const };
      return replyToMine(me.db, me.org, me.customerId, me.user, data);
    }),
  );
