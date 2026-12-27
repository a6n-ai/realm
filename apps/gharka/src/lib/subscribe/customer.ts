import { atomic, newId } from "@foundry/database";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import { isStaffEmail } from "../auth/membership";
import { createCoinService } from "../coins/service";
import { type CouponRefusal, refusalText } from "../coupons/pricing";
import { normalizePhone } from "../customers/phone";
import { createOrderPeriodsService } from "../delivery-options/service";
import { pickForDays, resolvePick } from "../order-periods/period";
import { createMenuService } from "../menu/service";
import type { PauseLimits } from "../orders/pause-limits";
import { awaitsPayment } from "../orders/pay-by";
import { createOrderService, type OrderResult } from "../orders/service";
import { codEnabled } from "../payments/cod";
import type { AddressInput } from "../customers/schemas";
import { toIso, startWindow, } from "../plan-builder";
import { createSettingsService } from "../settings/service";
import type { CouponQuoteInput, DeliveryInput, PlaceOrderInput } from "./schemas";

export type LinkResult = { ok: true; customerId: string } | { ok: false; code: "unverified" | "conflict" | "staff" };
export type Profile = { name: string; ownName: boolean; phone: string | null; dietary: string | null; address: AddressInput | null };
export type MyPlan = {
  id: string;
  planName: string;
  status: string;
  paymentStatus: string;
  startDate: string;
  lastDate: string | null;
  nextDate: string | null;
  remaining: number;
  days: number;
  meals: string[];
  portion: string;
  address: string | null;
  totalAed: number;
  vatBps: number;
  coinDiscountAed: number;
  /** The coupon on the order, with what it took off. */
  couponCode: string | null;
  couponDiscountAed: number;
  /** Coins this order will earn once its payment is confirmed; 0 once paid, when earning is off, or for a cancelled order. */
  earnCoins: number;
  /** Pay-first and not paid in full yet: it starts when the money arrives. */
  payFirst: boolean;
  /** Its last delivery day has passed. */
  over: boolean;
  /** The /plan query that picks the same plan again, opened at the dates. */
  renew: string;
};
export type LinkUser = { id: string; email: string; name: string; emailVerified: boolean };

const isUnique = (e: unknown) => /UNIQUE constraint failed/i.test(String((e as { cause?: unknown })?.cause ?? e));

const audit = (org: string, userId: string, action: string, target: string) =>
  sql`INSERT INTO audit_log (id, created_at, created_by, organization_id, action, actor_id, target, data)
    SELECT ${newId("aud")}, ${Date.now()}, ${userId}, ${org}, ${action}, ${userId}, ${target}, '{}'`;

export async function linkedId(db: CrmDb, org: string, userId: string): Promise<string | undefined> {
  const [row] = await db.all<{ id: string }>(sql`SELECT id FROM customers WHERE organization_id = ${org} AND user_id = ${userId}`);
  return row?.id;
}

/** The customer record this account owns: the one already linked, else the unclaimed one with its email, else a new one. */
export async function linkCustomer(db: CrmDb, org: string, user: LinkUser): Promise<LinkResult> {
  if (await isStaffEmail(db, user.email)) return { ok: false, code: "staff" };
  // An unverified address proves nothing about who owns the record that carries it.
  if (!user.emailVerified) return { ok: false, code: "unverified" };
  const had = await linkedId(db, org, user.id);
  if (had) return { ok: true, customerId: had };

  const email = user.email.trim().toLowerCase();
  const now = Date.now();
  const [same] = await db.all<{ id: string; user_id: string | null }>(
    sql`SELECT id, user_id FROM customers WHERE organization_id = ${org} AND lower(email) = ${email}`,
  );
  if (same?.user_id && same.user_id !== user.id) return { ok: false, code: "conflict" };

  const id = same?.id ?? newId("cus");
  try {
    await atomic(db, () => [
      same
        ? sql`UPDATE customers SET user_id = ${user.id}, updated_at = ${now}, updated_by = ${user.id}
            WHERE id = ${id} AND organization_id = ${org} AND user_id IS NULL`
        : sql`INSERT INTO customers (id, created_at, created_by, updated_at, updated_by, organization_id, user_id, name, email, source)
            VALUES (${id}, ${now}, ${user.id}, ${now}, ${user.id}, ${org}, ${user.id}, ${user.name.trim() || email}, ${email}, 'website')`,
      { onlyIfPreviousChanged: 1 as const, query: audit(org, user.id, same ? "customer.link" : "customer.signup", id) },
    ]);
  } catch (e) {
    // Another tab got there first; the unique indexes decide, and the row it wrote is read below.
    if (!isUnique(e)) throw e;
  }
  const linked = await linkedId(db, org, user.id);
  return linked ? { ok: true, customerId: linked } : { ok: false, code: "conflict" };
}

type AddressRow = { label: string; building: string; street: string | null; area: string; emirate: string; instructions: string | null };

const defaultAddress = async (db: CrmDb, org: string, customerId: string) => {
  const [a] = await db.all<AddressRow>(sql`SELECT label, building, street, area, emirate, instructions FROM customer_addresses
    WHERE customer_id = ${customerId} AND organization_id = ${org} AND is_default = 1`);
  return a;
};

export async function profileOf(db: CrmDb, org: string, customerId: string): Promise<Profile> {
  const [[c], a] = await Promise.all([
    db.all<{ name: string; phone: string | null; dietary: string | null; own: number }>(
      sql`SELECT name, phone, dietary, (created_by = user_id) AS own FROM customers WHERE id = ${customerId} AND organization_id = ${org}`,
    ),
    defaultAddress(db, org, customerId),
  ]);
  const address = a
    ? { label: a.label, building: a.building, street: a.street ?? undefined, area: a.area, emirate: a.emirate as AddressInput["emirate"], instructions: a.instructions ?? undefined }
    : null;
  return { name: c!.name, ownName: Boolean(c!.own), phone: c!.phone, dietary: c!.dietary, address };
}

/** Saves the phone, fills what else the record lacks and makes this the default address. Only the phone replaces what staff typed. */
export async function saveDelivery(
  db: CrmDb,
  org: string,
  customerId: string,
  userId: string,
  input: DeliveryInput,
): Promise<{ ok: true } | { ok: false; code: "phone_taken" | "invalid" }> {
  const phone = normalizePhone(input.phone);
  if (!phone) return { ok: false, code: "invalid" };
  const a = input.address;
  const had = await defaultAddress(db, org, customerId);
  const same =
    had && (["label", "building", "street", "area", "emirate", "instructions"] as const).every((k) => (had[k] ?? "") === (a[k] ?? ""));
  const now = Date.now();
  try {
    await atomic(db, () => [
      // A name from the first sign-up may have been typed by someone else, so its owner can correct it.
      sql`UPDATE customers SET name = CASE WHEN created_by = ${userId} THEN ${input.name ?? sql`name`} ELSE name END, phone = ${phone}, dietary = coalesce(nullif(dietary, ''), ${input.dietary || null}),
          updated_at = ${now}, updated_by = ${userId}
        WHERE id = ${customerId} AND organization_id = ${org}`,
      ...(same
        ? []
        : [
            sql`UPDATE customer_addresses SET is_default = 0 WHERE customer_id = ${customerId} AND organization_id = ${org}`,
            sql`INSERT INTO customer_addresses (id, created_at, created_by, updated_at, updated_by, organization_id, customer_id, label, building, street, area, emirate, instructions, is_default)
              VALUES (${newId("cad")}, ${now}, ${userId}, ${now}, ${userId}, ${org}, ${customerId}, ${a.label}, ${a.building}, ${a.street ?? null}, ${a.area}, ${a.emirate}, ${a.instructions ?? null}, 1)`,
          ]),
      audit(org, userId, "customer.delivery", customerId),
    ]);
  } catch (e) {
    if (isUnique(e)) return { ok: false, code: "phone_taken" };
    throw e;
  }
  return { ok: true };
}

// Only these columns leave the server: notes, owner and who sold it are staff data.
export async function myPlans(db: CrmDb, org: string, customerId: string, now: () => number = Date.now): Promise<MyPlan[]> {
  const today = toIso(startWindow(new Date(now()), await createSettingsService(db, org, now).rules()).today);
  const times = await db.all<{ key: string; label: string }>(sql`SELECT key, label FROM meal_times WHERE organization_id = ${org} ORDER BY sort_order`);
  const periods = await createOrderPeriodsService(db, org).list();
  const waiting = new Map((await createCoinService(db, org, now).pending(customerId)).map((p) => [p.orderId, p.coins]));
  const rows = await db.all<Omit<MyPlan, "totalAed" | "coinDiscountAed" | "couponDiscountAed" | "earnCoins" | "renew" | "meals" | "over" | "payFirst"> & { finalDate: string | null; payBy: string | null; total: number; coinDiscount: number; couponDiscount: number; planKey: string; tier: string; meals: string; weekdays: string | null }>(sql`SELECT o.id, o.address_text AS address, coalesce(p.name, o.plan_key) AS planName, o.status, o.plan_key AS planKey, o.tier, coalesce(z.name, '') AS portion, o.meals, o.days, o.delivery_weekdays AS weekdays,
      o.payment_status AS paymentStatus, o.pay_by AS payBy, o.start_date AS startDate, o.total, o.coin_discount AS coinDiscount, o.coupon_code AS couponCode, o.coupon_discount AS couponDiscount, o.vat_bps AS vatBps,
      max(d.date) AS lastDate, min(CASE WHEN d.date >= ${today} THEN d.date END) AS nextDate, count(CASE WHEN d.date >= ${today} THEN 1 END) AS remaining,
      (SELECT max(x.date) FROM deliveries x WHERE x.order_id = o.id) AS finalDate
    FROM orders o
    LEFT JOIN plans p ON p.key = o.plan_key AND p.organization_id = o.organization_id
    LEFT JOIN portion_sizes z ON z.organization_id = o.organization_id AND z.key = o.tier
    LEFT JOIN deliveries d ON d.order_id = o.id AND d.status = 'scheduled'
    WHERE o.customer_id = ${customerId} AND o.organization_id = ${org}
    GROUP BY o.id ORDER BY o.start_date DESC`);
  return rows.map(({ total, coinDiscount, couponDiscount, planKey, tier, meals, days, weekdays, finalDate, payBy, ...r }) => {
    const picked = meals.split(",");
    const again = weekdays ? pickForDays(periods, JSON.parse(weekdays) as string[], days) : null;
    return {
      ...r,
      days,
      meals: times.filter((t) => picked.includes(t.key)).map((t) => t.label),
      totalAed: total / 100,
      coinDiscountAed: coinDiscount / 100,
      couponDiscountAed: couponDiscount / 100,
      earnCoins: waiting.get(r.id) ?? 0,
      payFirst: awaitsPayment({ status: r.status, payBy, paymentStatus: r.paymentStatus, total }),
      // A paused day still to come can be resumed, so it keeps the plan open.
      over: r.status === "completed" || (r.status === "active" && finalDate !== null && finalDate < today),
      // With no period that sells the same again, `days` makes the plan page say the choices changed.
      renew: new URLSearchParams({ plan: planKey, portion: tier, meals, ...(again ? { period: again.period, set: again.set, n: String(again.count) } : { days: String(days) }), step: "3" }).toString(),
    };
  });
}

/** Whether a running plan already delivers inside these dates. Only a note for the customer: plans may share days. */
export async function overlaps(db: CrmDb, org: string, customerId: string, dates: string[]): Promise<boolean> {
  const [clash] = await db.all(sql`SELECT 1 FROM deliveries d JOIN orders o ON o.id = d.order_id
    WHERE o.customer_id = ${customerId} AND o.organization_id = ${org} AND o.status = 'active' AND d.status = 'scheduled'
      AND d.date BETWEEN ${dates[0]} AND ${dates.at(-1)} LIMIT 1`);
  return Boolean(clash);
}

export type MyDelivery = { date: string; status: string; canPause: boolean; canResume: boolean; closed: boolean; makeup: boolean; movedTo: string | null; cutoffAt: number; moveTo?: string[] };
export type MyDeliveries = { id: string; planName: string; status: string; deliveries: MyDelivery[]; moveTo: string[]; today: string; timeZone: string; limits: PauseLimits };

export const ownedOrder = async (db: CrmDb, org: string, customerId: string, orderId: string) => {
  const [o] = await db.all<{ id: string; planName: string; status: string }>(sql`SELECT o.id, coalesce(p.name, o.plan_key) AS planName, o.status
    FROM orders o LEFT JOIN plans p ON p.key = o.plan_key AND p.organization_id = o.organization_id
    WHERE o.id = ${orderId} AND o.customer_id = ${customerId} AND o.organization_id = ${org}`);
  return o;
};

export type CouponQuote =
  | { ok: true; code: string; discountAed: number; totalAed: number; earnCoins: number; earnAed: number }
  | { ok: false; code: CouponRefusal | "invalid" | "signed_out"; message: string };

/** Judges a typed code for this customer on the picked plan, with the price the order would be written at. Nothing is recorded: the order's own write counts the use. */
export async function couponQuote(db: CrmDb, org: string, customerId: string, input: CouponQuoteInput, now: () => number = Date.now): Promise<CouponQuote> {
  const { mealSizeId, meals, code, ...pick } = input;
  const price = await createOrderService(db, org, now).quote(mealSizeId, pick, meals, { code, customerId });
  if (!price) return { ok: false, code: "invalid", message: "We could not price this plan. Check your plan and try again." };
  if (price.refused) return { ok: false, code: price.refused.code, message: refusalText(price.refused.code, price.refused.minAed) };
  const vatBps = await createSettingsService(db, org, now).vatBps();
  const earn = await createCoinService(db, org, now).earnOn(price.total, vatBps);
  return { ok: true, code: price.coupon!.code, discountAed: price.couponOff / 100, totalAed: price.total / 100, earnCoins: earn.coins, earnAed: earn.aed };
}

/**
 * An order from the public stepper, paid in cash or by card. It waits for staff, or for the card payment, to start it; price, plan and
 * address come from the server, and only an order period on sale is taken.
 */
export async function placeOrder(db: CrmDb, org: string, customerId: string, user: LinkUser, input: PlaceOrderInput, now: () => number = Date.now, cardOpen = false): Promise<OrderResult & { earnCoins?: number }> {
  const [cod, profile, periods, rules] = await Promise.all([codEnabled(db, org), profileOf(db, org, customerId), createOrderPeriodsService(db, org).list(), createSettingsService(db, org, now).rules()]);
  const sold = resolvePick(periods, input, rules);
  const payable = input.payBy === "card" ? cardOpen : cod;
  if (!payable || !profile.phone || !profile.address || !sold) return { ok: false, code: "invalid" };
  const actor = { userId: user.id, name: user.name, organizationId: org, role: "customer", permissions: [] };
  const made = await createOrderService(db, org, now).create({ customerId, mealSizeId: input.mealSizeId, periodId: sold.period.id, weekdays: sold.codes, count: sold.count, startDate: input.start, endDate: input.end, meals: input.meals, useCoins: input.useCoins, couponCode: input.couponCode, deliverySlot: input.deliverySlot, payBy: input.payBy === "card" ? "prepaid" : "cash" }, actor, { waiting: true });
  if (!made.ok) return made;
  // From the stored order, so it is the total after the coins just spent.
  const earned = (await createCoinService(db, org, now).pending(customerId)).find((p) => p.orderId === made.id);
  return { ...made, earnCoins: earned?.coins ?? 0 };
}

/** One of this customer's own orders with every delivery day; null for anyone else's. Cut-offs and staff ids stay on the server. */
export async function myDeliveries(db: CrmDb, org: string, customerId: string, orderId: string, now: () => number = Date.now): Promise<MyDeliveries | null> {
  const o = await ownedOrder(db, org, customerId, orderId);
  if (!o) return null;
  const rows = await db.all<{ id: string; date: string; status: string; cutoff_at: number; makeup_for: string | null; holiday_id: string | null }>(
    sql`SELECT id, date, status, cutoff_at, makeup_for, holiday_id FROM deliveries WHERE order_id = ${orderId} AND organization_id = ${org} AND status <> 'cancelled' ORDER BY date`,
  );
  const at = now();
  const orders = createOrderService(db, org, now);
  const moveTo = o.status === "active" ? await orders.moveTargets(orderId) : [];
  // A paused day moved again has its own choices: its present add-back day does not count towards them.
  const paused = o.status === "active" ? rows.filter((d) => d.status === "paused" && !d.holiday_id && at < d.cutoff_at) : [];
  const again = new Map(await Promise.all(paused.map(async (d) => [d.id, await orders.moveTargets(orderId, d.id)] as const)));
  const today = toIso(startWindow(new Date(at), await createSettingsService(db, org, now).rules()).today);
  return {
    ...o,
    today,
    timeZone: (await createSettingsService(db, org, now).rules()).timeZone,
    limits: await createSettingsService(db, org, now).pauseLimits(),
    moveTo,
    deliveries: rows.map((d) => {
      const open = o.status === "active" && at < d.cutoff_at;
      return {
        moveTo: again.get(d.id),
        date: d.date,
        status: d.status,
        canPause: open && d.status === "scheduled",
        canResume: open && d.status === "paused" && !d.holiday_id,
        closed: Boolean(d.holiday_id),
        makeup: Boolean(d.makeup_for),
        movedTo: rows.find((r) => r.makeup_for === d.id)?.date ?? null,
        cutoffAt: d.cutoff_at,
      };
    }),
  };
}

/** Pause or resume one day of the customer's own order, by the rules staff get plus the kitchen's pause limits. */
/** One day's dishes for the customer's own order; null when the order is not theirs or the menu is not released. */
export async function myDayMeals(db: CrmDb, org: string, customerId: string, orderId: string, date: string, now: () => number = Date.now) {
  if (!(await ownedOrder(db, org, customerId, orderId))) return null;
  return createMenuService(db, org, now).orderDay(orderId, date);
}

/** The customer picks a dish for one meal of one day. */
export async function chooseMyDish(db: CrmDb, org: string, customerId: string, user: LinkUser, input: { orderId: string; date: string; category: string; dishId: string }, now: () => number = Date.now) {
  if (!(await ownedOrder(db, org, customerId, input.orderId))) return { ok: false as const, code: "not_found" as const };
  return createMenuService(db, org, now).choose(input.orderId, input.date, input.category, input.dishId, { userId: user.id, name: user.name, organizationId: org, role: "customer", permissions: [] });
}

/** Many days at once, one at a time through the same checks; stops at the first one refused. */
export async function changeMyDays(db: CrmDb, org: string, customerId: string, user: LinkUser, input: { orderId: string; pause: string[]; resume: string[] }, now: () => number = Date.now) {
  const todo = [...[...input.resume].sort().reverse().map((date) => ({ date, action: "resume" as const })), ...[...input.pause].sort().map((date) => ({ date, action: "pause" as const }))];
  let done = 0;
  for (const change of todo) {
    const res = await changeMyDay(db, org, customerId, user, { orderId: input.orderId, ...change }, now);
    if (!res.ok) return { ok: false as const, code: res.code, done };
    done++;
  }
  return { ok: true as const, done };
}

export async function changeMyDay(
  db: CrmDb,
  org: string,
  customerId: string,
  user: LinkUser,
  input: { orderId: string; date: string; action: "pause" | "resume" | "move"; to?: string },
  now: () => number = Date.now,
): Promise<OrderResult> {
  if (!(await ownedOrder(db, org, customerId, input.orderId))) return { ok: false, code: "not_found" };
  const orders = createOrderService(db, org, now);
  const actor = { userId: user.id, name: user.name, organizationId: org, role: "customer", permissions: [] };
  if (input.action === "resume") return orders.resumeDay(input.orderId, input.date, actor, { limited: true });
  if (input.action === "move" && !input.to) return { ok: false, code: "bad_day" };
  if (input.action === "move") {
    const [day] = await db.all<{ status: string }>(sql`SELECT status FROM deliveries WHERE order_id = ${input.orderId} AND organization_id = ${org} AND date = ${input.date}`);
    if (day?.status === "paused") return orders.moveMakeup(input.orderId, input.date, input.to!, actor);
  }
  return orders.pauseDay(input.orderId, input.date, actor, { limited: true, to: input.action === "move" ? input.to : undefined });
}
