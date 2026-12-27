import { newId } from "@foundry/database";
import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { env, waitUntil } from "cloudflare:workers";
import type { CrmDb } from "../../db/client";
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
import { type CardPayOutcome, createCardPay } from "../payments/card-pay";
import { createPaymentService } from "../payments/service";
import { cardGateway, cardKey, stripeDepsFor } from "../payments/stripe";
import { deliveryDates } from "../orders/schedule";
import { orderRules } from "../rules";
import { validate } from "../schemas";
import { createSettingsService } from "../settings/service";
import { siteOrgId } from "../site-org";
import { writeWithUploads } from "../tickets/attachments";
import { createTicketCategoryService, offered } from "../tickets/categories";
import { type MyTicket, myReplyTimes, myTicket, myTickets, openTicket, rateMine, replyToMineWithFiles } from "../tickets/customer";
import { supportHoursView, type SupportHoursView } from "../tickets/hours";
import { publishIf } from "../tickets/publish";
import { openTicketFormSchema, rateTicketSchema, ticketFormSchema, ticketIdSchema } from "../tickets/schemas";
import { createDraftService } from "../unfinished/service";
import { COUPON_TRIES, refusalText } from "../coupons/pricing";
import { withinLimit } from "../rate-limit";
import { currentCustomer, linkedCustomer } from "./current";
import { changeMyDay, changeMyDays, chooseMyDish, couponQuote, myDayMeals, linkedId, myDeliveries, myPlans, type MyPlan, overlaps, ownedOrder, placeOrder, type Profile, profileOf, saveDelivery } from "./customer";
import { currentPlan } from "./plan-state";
import { changeDaySchema, couponQuoteSchema, changeDaysSchema, chooseDishSchema, myDaySchema, deliverySchema, ordersDeliveriesSchema, overlapSchema, paidOrderSchema, payOrderSchema, placeOrderSchema } from "./schemas";

/** `card` is Stripe's browser key while card payment is open, else null. */
export type Me =
  | { state: "signed_out" }
  | { state: "conflict" }
  | { state: "staff" }
  | { state: "ok"; userId: string; email: string; profile: Profile; plans: MyPlan[]; cod: boolean; card: string | null; coins: number; slots: string[]; referrals: boolean; supportReplies: Record<string, number> };

const current = () => currentCustomer(env, getRequestHeaders());

/** Card payment is open exactly while this kitchen's Stripe is connected. */
const cardOpen = async (db: CrmDb, org: string) => cardKey(await stripeDepsFor(env, db, org));

// A stolen-card tester would run many cards against one order.
const CARD_TRIES = 15;

/** The signed-in customer's card payments for one of their own orders; null when the order is not theirs. */
async function cardPayFor(orderId: string) {
  const me = await current();
  if (!me?.link.ok || !(await ownedOrder(me.db, me.org, me.link.customerId, orderId))) return null;
  const gateway = await cardGateway(await stripeDepsFor(env, me.db, me.org), `${env.BETTER_AUTH_URL.replace(/\/$/, "")}/`);
  return { cards: createCardPay(me.db, me.org, gateway), db: me.db, userId: me.user.id, customerId: me.link.customerId };
}

type Seen = { me: Me; db?: CrmDb; org?: string; customerId?: string };

async function loadMe(): Promise<Seen> {
  checkCustomerOrigin(env, getRequestHeaders());
  const me = await current();
  if (!me || (!me.link.ok && me.link.code === "unverified")) return { me: { state: "signed_out" } };
  if (!me.link.ok) return { me: { state: me.link.code === "staff" ? "staff" : "conflict" } };
  const { db, org, user } = me;
  const customerId = me.link.customerId;
  const coinSvc = createCoinService(db, org);
  const [profile, plans, cod, card, coins, s, slots, supportReplies] = await Promise.all([
    profileOf(db, org, customerId),
    myPlans(db, org, customerId),
    codEnabled(db, org),
    cardOpen(db, org),
    coinSvc.balance(customerId),
    coinSvc.settings(),
    createSettingsService(db, org).deliverySlots(),
    myReplyTimes(db, org, customerId),
  ]);
  return { me: { state: "ok", userId: user.id, email: user.email, profile, plans, cod, card, coins, slots, referrals: s.referrerCoins > 0 || s.friendCoins > 0, supportReplies }, db, org, customerId };
}

// POST because the first visit links the account to its record.
export const meFn = createServerFn({ method: "POST" }).handler(() => open(async (): Promise<Me> => (await loadMe()).me));

// The home page in one request: the customer and the plan that opens first (the running one, else the newest) with its deliveries.
export const homeFn = createServerFn({ method: "POST" }).handler(() =>
  open(async () => {
    const { me, db, org, customerId } = await loadMe();
    const plan = me.state === "ok" ? currentPlan(me.plans) : undefined;
    const detail = plan && db && org && customerId ? await myDeliveries(db, org, customerId, plan.id) : null;
    return { me, detail };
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
      if (data.couponCode && !(await withinLimit(me.db, `coupon:${me.link.customerId}`, COUPON_TRIES))) return { ok: false as const, code: "coupon_rate" as const };
      const card = data.payBy === "card";
      const made = await placeOrder(me.db, me.org, me.link.customerId, me.user, data, Date.now, card && (await cardOpen(me.db, me.org)) !== null);
      return made.ok && card ? { ...made, dueAed: (await createPaymentService(me.db, me.org).forOrder(made.id))?.outstandingAed ?? 0 } : made;
    }),
  );

/** Charges the card typed into the popup, for what the order still owes. */
export const payOrderFn = createServerFn({ method: "POST" })
  .validator(validate(payOrderSchema))
  .handler(({ data }) =>
    open(async (): Promise<CardPayOutcome> => {
      checkCustomerOrigin(env, getRequestHeaders());
      const mine = await cardPayFor(data.orderId);
      if (!mine) return { kind: "failed", message: "Sign in again to pay for this order." };
      if (!(await withinLimit(mine.db, `card:${mine.customerId}`, CARD_TRIES))) return { kind: "failed", message: "Too many tries. Wait an hour, then try again." };
      return mine.cards.pay(data.orderId, mine.userId, data.tokenId);
    }),
  );

/** Where the payment stands once the customer has finished the bank step. */
export const paidOrderFn = createServerFn({ method: "POST" })
  .validator(validate(paidOrderSchema))
  .handler(({ data }) =>
    open(async () => {
      checkCustomerOrigin(env, getRequestHeaders());
      return (await cardPayFor(data.orderId))?.cards.check(data.orderId) ?? ("processing" as const);
    }),
  );

// The code judged for the signed-in customer: the limits and the first-order rule are theirs. POST, so it is never cached.
export const checkCouponFn = createServerFn({ method: "POST" })
  .validator(validate(couponQuoteSchema))
  .handler(({ data }) =>
    open(async () => {
      checkCustomerOrigin(env, getRequestHeaders());
      const me = await current();
      if (!me?.link.ok) return { ok: false as const, code: "signed_out" as const, message: "Sign in again to use a code." };
      if (!(await withinLimit(me.db, `coupon:${me.link.customerId}`, COUPON_TRIES))) return { ok: false as const, code: "coupon_rate" as const, message: refusalText("coupon_rate") };
      return couponQuote(me.db, me.org, me.link.customerId, data);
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

const hoursFor = async (db: CrmDb, org: string): Promise<SupportHoursView | null> => {
  const settings = createSettingsService(db, org);
  const [cfg, gen] = await Promise.all([settings.supportHours(), settings.general()]);
  return supportHoursView(cfg, gen.timeZone);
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
    const me = await linkedCustomer(env, getRequestHeaders());
    if (!me) return { tickets: [] as MyTicket[], hours: null as SupportHoursView | null };
    const [tickets, hours] = await Promise.all([myTickets(me.db, me.org, me.customerId), hoursFor(me.db, me.org)]);
    return { tickets, hours };
  }),
);

export const myTicketFn = createServerFn({ method: "GET" })
  .validator(validate(ticketIdSchema))
  .handler(({ data }) =>
    open(async () => {
      const me = await linkedCustomer(env, getRequestHeaders());
      if (!me) return { ticket: null, hours: null as SupportHoursView | null };
      const [ticket, hours] = await Promise.all([myTicket(me.db, me.org, me.customerId, data.id), hoursFor(me.db, me.org)]);
      return { ticket, hours };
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
      const res = await replyToMineWithFiles(env.FILES, me.db, me.org, me.customerId, me.user, { id, body }, data);
      return publishIf(env, me.db, waitUntil, res, "customer_message", id);
    }),
  );

export const rateTicketFn = createServerFn({ method: "POST" })
  .validator(validate(rateTicketSchema))
  .handler(({ data }) =>
    open(async () => {
      checkCustomerOrigin(env, getRequestHeaders());
      const me = await linkedCustomer(env, getRequestHeaders());
      if (!me) return { ok: false as const, code: "signed_out" as const };
      const res = await rateMine(me.db, me.org, me.customerId, data);
      return publishIf(env, me.db, waitUntil, res, "rating", data.id);
    }),
  );
