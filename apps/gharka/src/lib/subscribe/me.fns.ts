import { newId } from "@foundry/database";
import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { env, waitUntil } from "cloudflare:workers";
import { checkCustomerOrigin } from "../auth/actor";
import { getSession } from "../auth/session";
import { createCoinService } from "../coins/service";
import { depsFor } from "../deps";
import { createDeliveryOptionsService } from "../delivery-options/service";
import { estimateLinkSchema } from "../estimate/schemas";
import { open } from "../guarded.fns";
import { createMenuService } from "../menu/service";
import { codEnabled } from "../payments/cod";
import { deliveryDates } from "../orders/schedule";
import { orderRules } from "../rules";
import { validate } from "../schemas";
import { createSettingsService } from "../settings/service";
import { siteOrgId } from "../site-org";
import { writeWithUploads } from "../tickets/attachments";
import { myTicket, myTickets, openTicket, replyToMine } from "../tickets/customer";
import { publishIf } from "../tickets/publish";
import { customerReplySchema, openTicketFormSchema, openTicketSchema, ticketFormSchema, ticketIdSchema } from "../tickets/schemas";
import { createDraftService } from "../unfinished/service";
import { currentCustomer, linkedCustomer } from "./current";
import { changeMyDay, changeMyDays, chooseMyDish, myDayMeals, linkedId, myDeliveries, myPlans, type MyPlan, overlaps, placeOrder, type Profile, profileOf, saveDelivery } from "./customer";
import { changeDaySchema, changeDaysSchema, chooseDishSchema, myDaySchema, deliverySchema, ordersDeliveriesSchema, overlapSchema, placeOrderSchema } from "./schemas";

export type Me =
  | { state: "signed_out" }
  | { state: "conflict" }
  | { state: "staff" }
  | { state: "ok"; email: string; profile: Profile; plans: MyPlan[]; cod: boolean; coins: number; referrals: boolean };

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
    const [profile, plans, cod, coins, s] = await Promise.all([profileOf(db, org, me.link.customerId), myPlans(db, org, me.link.customerId), codEnabled(db, org), coinSvc.balance(me.link.customerId), coinSvc.settings()]);
    return { state: "ok", email: user.email, profile, plans, cod, coins, referrals: s.referrerCoins > 0 || s.friendCoins > 0 };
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
      if (me?.link.ok) await createDraftService(me.db, me.org).save(me.link.customerId, data);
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
      const [rules, { frequencies }] = await Promise.all([createSettingsService(db, org).rules(), createDeliveryOptionsService(db, org).list()]);
      const weekdays = frequencies.find((f) => f.id === data.freq)?.weekdays;
      return overlaps(db, org, customerId, deliveryDates(data.start, data.days, orderRules(rules, weekdays)));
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

export const myTicketsFn = createServerFn({ method: "GET" }).handler(() =>
  open(async () => {
    const me = await linkedCustomer(env, getRequestHeaders());
    return me ? myTickets(me.db, me.org, me.customerId) : [];
  }),
);

export const myTicketFn = createServerFn({ method: "GET" })
  .validator(validate(ticketIdSchema))
  .handler(({ data }) =>
    open(async () => {
      const me = await linkedCustomer(env, getRequestHeaders());
      return me ? myTicket(me.db, me.org, me.customerId, data.id) : null;
    }),
  );

export const openTicketFn = createServerFn({ method: "POST" })
  .validator(validate(openTicketSchema))
  .handler(({ data }) =>
    open(async () => {
      checkCustomerOrigin(env, getRequestHeaders());
      const me = await linkedCustomer(env, getRequestHeaders());
      if (!me) return { ok: false as const, code: "signed_out" as const };
      return publishIf(env, me.db, waitUntil, await openTicket(me.db, me.org, me.customerId, me.user.id, data), "customer_message", null);
    }),
  );

export const replyTicketFn = createServerFn({ method: "POST" })
  .validator(validate(customerReplySchema))
  .handler(({ data }) =>
    open(async () => {
      checkCustomerOrigin(env, getRequestHeaders());
      const me = await linkedCustomer(env, getRequestHeaders());
      if (!me) return { ok: false as const, code: "signed_out" as const };
      return publishIf(env, me.db, waitUntil, await replyToMine(me.db, me.org, me.customerId, me.user, data), "customer_message", data.id);
    }),
  );

export const openTicketFormFn = createServerFn({ method: "POST" })
  .validator((data: FormData) => data)
  .handler(({ data }) =>
    open(async () => {
      checkCustomerOrigin(env, getRequestHeaders());
      const me = await linkedCustomer(env, getRequestHeaders());
      if (!me) return { ok: false as const, code: "signed_out" as const };
      const parsed = openTicketFormSchema.safeParse(data);
      if (!parsed.success) return { ok: false as const, code: "invalid" as const };
      const id = newId("tkt");
      const res = await writeWithUploads(env.FILES, id, data, parsed.data.body, (extra) => openTicket(me.db, me.org, me.customerId, me.user.id, parsed.data, Date.now, { id, ...extra }));
      return publishIf(env, me.db, waitUntil, res, "customer_message", null);
    }),
  );

export const replyTicketFormFn = createServerFn({ method: "POST" })
  .validator((data: FormData) => data)
  .handler(({ data }) =>
    open(async () => {
      checkCustomerOrigin(env, getRequestHeaders());
      const me = await linkedCustomer(env, getRequestHeaders());
      if (!me) return { ok: false as const, code: "signed_out" as const };
      const parsed = ticketFormSchema.safeParse(data);
      if (!parsed.data?.id) return { ok: false as const, code: "invalid" as const };
      const { id, body } = parsed.data;
      const res = await writeWithUploads(env.FILES, id, data, body, (extra) => replyToMine(me.db, me.org, me.customerId, me.user, { id, body }, Date.now, extra));
      return publishIf(env, me.db, waitUntil, res, "customer_message", id);
    }),
  );
