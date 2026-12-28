import { itemTimeIds } from "../catalog/item-time";
import { cutoffMsFor } from "@foundry/commons";
import { atomic, newId } from "@foundry/database";
import { type SQL, sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";
import { coinSpend, coinSync, createCoinService } from "../coins/service";
import { type CouponRefusal } from "../coupons/pricing";
import { couponSync, couponUse, createCouponService } from "../coupons/service";
import { phoneNeedle } from "../customers/phone";
import { createOrderPeriodsService } from "../delivery-options/service";
import { type PeriodPick, resolvePick, setKey } from "../order-periods/period";
import { priceOrder } from "../discounts/pricing";
import { createDiscountService } from "../discounts/service";
import { addDays, fromIso, isDeliveryDay, startWindow, toIso } from "../plan-builder";
import { createMealTimeService } from "../meal-times/service";
import { emailStmt } from "../notify/outbox";
import { createOwnerService } from "../owners/service";
import { type BusinessRules, orderRules } from "../rules";
import { createSettingsService } from "../settings/service";
import { overPauseLimit, type PauseLimits, splitsOverLimit } from "./pause-limits";
import { isValidPick, type MealTime, type PickItem, type PickRule, pickKey, pickLabel, pickPrice, validPicks } from "./meal-pick";
import { cutoffAt, deliveryDates, nextDeliveryAfter } from "./schedule";
import { pageAt } from "../paging";
import { owedOf } from "../payments/service";
import { awaitsPayment } from "./pay-by";
import { type CreateOrderInput, type OrderListInput, type OrderTab, PAYMENT_ACTIVITY } from "./schemas";

export const ORDER_PAGE = 25;
const weekdaysOf = (v: unknown) => (typeof v === "string" ? (JSON.parse(v) as string[]) : null);

export type OrderRow = {
  id: string;
  customerId: string;
  customerName: string;
  ownerName: string | null;
  planKey: string;
  planName: string;
  tier: string;
  /** "" when the size has left the list. */
  sizeName: string;
  meals: string;
  mealsLabel: string;
  days: number;
  startDate: string;
  lastDate: string | null;
  nextDate: string | null;
  remaining: number;
  totalAed: number;
  coinsUsed: number;
  coinDiscountAed: number;
  /** The coupon on the order and what it took off, kept as it was on the day of the sale. */
  couponCode: string | null;
  couponDiscountAed: number;
  /** The VAT rate inside the total on the day of the sale, percent x100. */
  vatBps: number;
  status: string;
  paymentStatus: string;
  /** Pay-first and not paid in full yet, so it cannot start. */
  awaitsPayment: boolean;
  createdAt: number;
  /** "Look out for"; null when the order is not flagged. */
  lookout: { note: string | null; at: number; by: string | null } | null;
};
export type SellableMealSize = { id: string; planKey: string; planName: string; tier: string; sizeName: string; scale: number; meals: string; name: string; description: string | null; priceAed: number; times: MealTime[]; rule: PickRule; prices: Record<string, number> };
export type DeliveryRow = { id: string; date: string; status: string; cutoffAt: number; makeupFor: string | null; holidayId: string | null; holidayName?: string | null; addressId?: string | null; addressText?: string | null };
export type ActivityData = Record<string, string | number | null>;
export type ActivityRow = { id: string; type: string; createdAt: number; actorName: string | null; actorKind: ActorKind; data: ActivityData | null };
export type ActorKind = "staff" | "customer" | "system";
export type ActivityQuery = { cursor?: string; q?: string; type?: string; by?: ActorKind; from?: string; to?: string };
export const ACTIVITY_PAGE = 50;
/** `earnCoins`: coins this order earns when its payment is confirmed; 0 once paid, cancelled, or while earning is off. */
/** Another plan of the same customer; `later` is bought after this one, which is what makes this one renewed. */
export type OtherPlan = { id: string; planName: string; startDate: string; lastDate: string | null; days: number; status: string; paymentStatus: string; later: boolean };
export type OrderInquiry = { id: string; name: string; stage: string; ownerName: string | null; followUpAt: number | null };
export type OrderDetail = OrderRow & { items: { name: string; count: number }[]; inquiry: OrderInquiry | null; others: OtherPlan[]; pauseLimits: PauseLimits; earnCoins: number; deliveryWeekdays: string[] | null; deliverySlot: string | null; pricePerDayAed: number; discountAed: number; discountPct: number; addressText: string | null; notes: string | null; customerPhone: string | null; customerEmail: string | null; ownerId: string | null; updatedAt: number; addressId: string | null; deliveries: DeliveryRow[]; activity: ActivityRow[]; activityNext: string | null };
export type OrderResult = { ok: true; id: string } | { ok: false; code: "invalid" | "bad_day" | "not_found" | "too_late" | "start_too_soon" | "already_converted" | "already_waiting" | "awaits_payment" | "coins_changed" | "pause_limit" | "overlap" | CouponRefusal; minAed?: number };

type Raw = Record<string, string | number | null>;

const ADDRESS_ACTIVITY = ["address_changed", "day_address_changed"];
const withoutAddresses = (a: ActivityRow): ActivityRow => {
  if (!a.data || !ADDRESS_ACTIVITY.includes(a.type)) return a;
  const { from: _from, to: _to, ...data } = a.data;
  return { ...a, data };
};

/** For a viewer without `customer:read`. Address ids stay: they say a day is different, not where it goes. */
export const withoutContact = (o: OrderDetail): OrderDetail => ({
  ...o,
  customerPhone: null,
  customerEmail: null,
  addressText: null,
  deliveries: o.deliveries.map((d) => ({ ...d, addressText: null })),
  activity: o.activity.map(withoutAddresses),
});

// What a tab means, given today in Dubai. "Ended" is an active order whose last day has passed.
function tabWhere(tab: OrderTab, today: string): SQL {
  switch (tab) {
    case "pending":
      return sql`o.status = 'pending'`;
    case "active":
      return sql`o.status = 'active' AND s.first_date <= ${today} AND s.last_date >= ${today}`;
    case "upcoming":
      return sql`o.status = 'active' AND s.first_date > ${today}`;
    case "ended":
      return sql`o.status = 'active' AND s.last_date < ${today}`;
    case "cancelled":
      return sql`o.status = 'cancelled'`;
    case "lookout":
      return sql`o.lookout_at IS NOT NULL`;
    default:
      return sql`1 = 1`;
  }
}

/** A saved address as it is written onto an order. */
const addressTextOf = (a: Raw) => [[a.building, a.street, a.area, a.emirate].filter(Boolean).join(", "), a.instructions].filter(Boolean).join(" · ");

const changedRows =(r: unknown) => (r as { meta?: { changes?: number } })?.meta?.changes === 1;

export function createOrderService(db: CrmDb, org: string, now: () => number = Date.now) {
  const rulesNow = () => createSettingsService(db, org, now).rules();
  const today = async () => toIso(startWindow(new Date(now()), await rulesNow()).today);

  const activity = (orderId: string, actor: Actor | null, type: string, data: ActivityData) =>
    sql`INSERT INTO order_activity (id, created_at, created_by, organization_id, order_id, type, data)
      SELECT ${newId("oac")}, ${now()}, ${actor?.userId ?? null}, ${org}, ${orderId}, ${type}, ${JSON.stringify(data)}`;

  // Per order: first and last live day, next day still to come, and live days left.
  const span = (t: string) => sql`(SELECT order_id, min(date) AS first_date, max(date) AS last_date,
      min(CASE WHEN date >= ${t} THEN date END) AS next_date, sum(date >= ${t}) AS remaining
    FROM deliveries WHERE organization_id = ${org} AND status = 'scheduled' GROUP BY order_id)`;

  // The days the customer's other running orders already deliver: no day gets two plans.
  const takenDays = async (orderId: string, from: string) => {
    const rows = await db.all<{ date: string }>(sql`SELECT d.date FROM deliveries d JOIN orders o ON o.id = d.order_id
      WHERE o.customer_id = (SELECT customer_id FROM orders WHERE id = ${orderId} AND organization_id = ${org}) AND o.id <> ${orderId}
        AND o.organization_id = ${org} AND o.status = 'active' AND d.status = 'scheduled' AND d.date >= ${from}`);
    return new Set(rows.map((r) => r.date));
  };

  // What a pause limit is judged on, and a condition that holds only while the paused days are still these.
  /** A paused day's add-back day, that day's own add-back, and so on. */
  const makeupsOf = (deliveryId: string | null) => sql`(
    WITH RECURSIVE chain(id) AS (
      SELECT id FROM deliveries WHERE makeup_for = ${deliveryId}
      UNION ALL SELECT x.id FROM deliveries x JOIN chain ON x.makeup_for = chain.id
    ) SELECT id FROM chain)`;

  const judgedPauses = async (orderId: string) => {
    const [limits, rows] = await Promise.all([
      createSettingsService(db, org, now).pauseLimits(),
      db.all<{ id: string; status: string; holidayId: string | null }>(sql`SELECT id, status, holiday_id AS holidayId FROM deliveries
        WHERE order_id = ${orderId} AND organization_id = ${org} AND status <> 'cancelled' ORDER BY date`),
    ]);
    const paused = rows.filter((r) => r.status === "paused").map((r) => r.id);
    const stillPaused = sql`FROM deliveries WHERE order_id = ${orderId} AND status = 'paused'`;
    const unchanged = sql`(SELECT count(*) ${stillPaused}) = ${paused.length} AND NOT EXISTS (SELECT 1 ${stillPaused} AND id NOT IN (SELECT value FROM json_each(${JSON.stringify(paused)})))`;
    return { limits, rows, unchanged };
  };

  const mealTimes = createMealTimeService(db, org);

  // What can be sold: an active meal size of an active plan, on a portion size the plan ticks and the kitchen has switched on, with at least one valid pick. `prices` are fils per pickKey.
  const sellable = async (where: SQL = sql`1 = 1`) => {
    const from = sql`FROM meal_sizes m JOIN plans p ON p.id = m.plan_id AND p.organization_id = m.organization_id
      JOIN plan_sizes s ON s.plan_id = m.plan_id AND s.size_key = m.tier
      JOIN portion_sizes z ON z.organization_id = m.organization_id AND z.key = m.tier AND z.active = 1
      WHERE m.organization_id = ${org} AND m.active = 1 AND p.active = 1 AND m.composition_key IS NOT NULL AND ${where}`;
    const [sizes, items, times, rule] = await Promise.all([
      db.all<{ id: string; plan_key: string; plan_name: string; tier: string; size_name: string; scale: number; meals: string; name: string; description: string | null; base_price: number }>(
        sql`SELECT m.id, p.key AS plan_key, p.name AS plan_name, m.tier, z.name AS size_name, z.scale, m.composition_key AS meals, m.name, m.description, m.base_price ${from}
          ORDER BY p.sort_order, z.sort_order, m.rowid`,
      ),
      // An item with no time, or a switched-off one, still counts towards the size's whole share.
      // `dish`: this plan has something to cook for the item, by the rule `allowedDishes` serves it by. A released menu is not asked for.
      db.all<PickItem & { mealSizeId: string; dish: number }>(sql`SELECT i.meal_size_id AS mealSizeId, coalesce(t.key, '') AS time, i.tu_amount AS tuAmount,
          EXISTS (SELECT 1 FROM dish_plans l JOIN dishes d ON d.id = l.dish_id AND d.organization_id = l.organization_id
            JOIN meal_sizes im ON im.id = i.meal_size_id JOIN plans ip ON ip.id = im.plan_id
            WHERE l.organization_id = i.organization_id AND l.plan_id = im.plan_id AND d.active = 1 AND d.category = i.category AND (ip.veg_only = 0 OR d.veg = 1)) AS dish
        FROM meal_size_items i LEFT JOIN meal_times t ON t.organization_id = i.organization_id AND t.id IN ${itemTimeIds}
        WHERE i.organization_id = ${org} AND i.meal_size_id IN (SELECT m.id ${from})`),
      mealTimes.list(),
      mealTimes.pickRule(),
    ]);
    return sizes.flatMap((m) => {
      const own = items.filter((i) => i.mealSizeId === m.id);
      const offered: MealTime[] = times.filter((t) => t.active && own.some((i) => i.time === t.key) && own.every((i) => i.time !== t.key || i.dish)).map(({ key, label, icon }) => ({ key, label, icon }));
      const prices: Record<string, number> = Object.fromEntries(validPicks(offered, rule).map((key) => [key, pickPrice(m.base_price, own, key.split(","))]));
      return Object.keys(prices).length ? [{ ...m, times: offered, rule, prices }] : [];
    });
  };

  const allTimes = (times: MealTime[]) => times.map((t) => t.key);

  const periods = () => createOrderPeriodsService(db, org).list();

  // Custom dates whose first day is no longer open have no price.
  const passed = (sold: NonNullable<ReturnType<typeof resolvePick>>, start: string | undefined, kitchen: BusinessRules) =>
    sold.period.unit === "custom" && fromIso(start!) < startWindow(new Date(now()), orderRules(kitchen, sold.codes)).earliest;

  /**
   * The server's price. A typed coupon is judged for this customer and comes off after the automatic discounts, under the same cap:
   * `total` is after it, `refused` says why a code did not apply (the price is then without it).
   */
  const priceFor = async (mealSizeId: string, sold: NonNullable<ReturnType<typeof resolvePick>>, meals: string[], coupon?: { code: string; customerId: string }) => {
    const discounts = createDiscountService(db, org);
    const day = await today();
    const [[m], rules, maxPct] = await Promise.all([sellable(sql`m.id = ${mealSizeId}`), discounts.active(day), discounts.cap()]);
    if (!m || !isValidPick(m.times, meals, m.rule)) return null;
    const key = pickKey(m.times, meals);
    const pricePerDay = m.prices[key];
    const price = priceOrder(pricePerDay, sold.days, rules, { periodId: sold.period.id, mealSizeId, maxPct });
    const out = { planKey: m.plan_key, planName: m.plan_name, tier: m.tier, meals: key, pricePerDay, ...price, subtotal: price.total, couponOff: 0, coupon: null as { id: string; code: string } | null, refused: null as { code: CouponRefusal; minAed?: number } | null };
    if (!coupon) return out;
    const checked = await createCouponService(db, org, now).check(coupon.code, coupon.customerId, price, maxPct, day);
    if (!checked.ok) return { ...out, refused: { code: checked.code, ...(checked.minOrder ? { minAed: checked.minOrder / 100 } : {}) } };
    return { ...out, total: price.total - checked.off, couponOff: checked.off, coupon: { id: checked.coupon.id, code: checked.coupon.code } };
  };

  const timeLabels = async () => new Map((await mealTimes.list()).map((t) => [t.key, t.label]));

  const select = (t: string) => sql`SELECT o.*, w.name AS owner_name, (SELECT name FROM users WHERE id = o.lookout_by) AS lookout_name, c.name AS customer_name, c.phone AS customer_phone, c.email AS customer_email, coalesce(p.name, o.plan_key) AS plan_name, coalesce(z.name, '') AS size_name,
      s.first_date, s.last_date, s.next_date, coalesce(s.remaining, 0) AS remaining
    FROM orders o JOIN customers c ON c.id = o.customer_id
    LEFT JOIN users w ON w.id = o.owner_id
    LEFT JOIN plans p ON p.organization_id = o.organization_id AND p.key = o.plan_key
    LEFT JOIN portion_sizes z ON z.organization_id = o.organization_id AND z.key = o.tier
    LEFT JOIN ${span(t)} s ON s.order_id = o.id`;

  const toRow = (r: Raw, labels: Map<string, string>): OrderRow => ({
    id: r.id as string,
    customerId: r.customer_id as string,
    customerName: r.customer_name as string,
    ownerName: r.owner_name as string | null,
    planKey: r.plan_key as string,
    planName: r.plan_name as string,
    tier: r.tier as string,
    sizeName: r.size_name as string,
    meals: r.meals as string,
    mealsLabel: pickLabel(labels, r.meals as string),
    days: r.days as number,
    startDate: r.start_date as string,
    lastDate: r.last_date as string | null,
    nextDate: r.next_date as string | null,
    remaining: Number(r.remaining ?? 0),
    totalAed: (r.total as number) / 100,
    coinsUsed: r.coins_used as number,
    coinDiscountAed: (r.coin_discount as number) / 100,
    couponCode: (r.coupon_code as string | null) ?? null,
    couponDiscountAed: ((r.coupon_discount as number) ?? 0) / 100,
    vatBps: r.vat_bps as number,
    status: r.status as string,
    paymentStatus: r.payment_status as string,
    awaitsPayment: awaitsPayment({ status: r.status as string, payBy: r.pay_by as string | null, paymentStatus: r.payment_status as string, total: r.total as number }),
    createdAt: r.created_at as number,
    lookout: r.lookout_at === null ? null : { note: r.lookout_note as string | null, at: r.lookout_at as number, by: r.lookout_name as string | null },
  });

  return {
    async list(input: OrderListInput): Promise<{ rows: OrderRow[]; page: number; pages: number }> {
      const t = await today();
      const like = input.q ? `%${phoneNeedle(input.q.toLowerCase())}%` : null;
      const where = sql`WHERE o.organization_id = ${org} AND ${tabWhere(input.tab, t)}
        ${input.customerId ? sql`AND o.customer_id = ${input.customerId}` : sql``}
        ${input.plan ? sql`AND o.plan_key = ${input.plan}` : sql``}
        ${input.payment ? sql`AND o.payment_status = ${input.payment}` : sql``}
        ${like ? sql`AND (lower(c.name) LIKE ${like} OR c.phone LIKE ${like} OR o.id LIKE ${like})` : sql``}`;
      // The tab condition reads the span join, so the count needs it too.
      const [n] = await db.all<{ n: number }>(sql`SELECT count(*) AS n FROM orders o JOIN customers c ON c.id = o.customer_id
        LEFT JOIN ${span(t)} s ON s.order_id = o.id ${where}`);
      const { page, pages, offset } = pageAt(n!.n, input.page, ORDER_PAGE);
      const rows = await db.all<Raw>(sql`${select(t)} ${where} ORDER BY o.created_at DESC LIMIT ${ORDER_PAGE} OFFSET ${offset}`);
      const labels = await timeLabels();
      return { rows: rows.map((r) => toRow(r, labels)), page, pages };
    },

    /** Every plan an order may be on, switched-off ones included. */
    planOptions: () => db.all<{ key: string; name: string }>(sql`SELECT key, name FROM plans WHERE organization_id = ${org} ORDER BY sort_order`),

    async counts(): Promise<Record<OrderTab, number>> {
      const t = await today();
      const [r] = await db.all<Record<OrderTab, number>>(sql`SELECT
          sum(${tabWhere("pending", t)}) AS pending, sum(${tabWhere("active", t)}) AS active, sum(${tabWhere("upcoming", t)}) AS upcoming,
          sum(${tabWhere("ended", t)}) AS ended, sum(${tabWhere("cancelled", t)}) AS cancelled, sum(${tabWhere("lookout", t)}) AS lookout, count(*) AS "all"
        FROM orders o LEFT JOIN ${span(t)} s ON s.order_id = o.id WHERE o.organization_id = ${org}`);
      return { pending: r?.pending ?? 0, active: r?.active ?? 0, upcoming: r?.upcoming ?? 0, ended: r?.ended ?? 0, cancelled: r?.cancelled ?? 0, lookout: r?.lookout ?? 0, all: r?.all ?? 0 };
    },

    /** Newest first. The cursor is the last row's time and rowid, so rows written in one instant are neither skipped nor repeated. */
    async activityPage(orderId: string, q: ActivityQuery, seePayments = false, hideContact = false): Promise<{ rows: ActivityRow[]; next: string | null }> {
      // Left out of the search too, or a matching row would confirm a guessed address.
      const searched = hideContact ? sql`CASE WHEN a.type IN ('address_changed', 'day_address_changed') THEN '' ELSE coalesce(a.data, '') END` : sql`coalesce(a.data, '')`;
      const { timeZone } = await rulesNow();
      // `cutoffMsFor` gives an hour on the day before, so midnight starting a date is asked for by the next one.
      const midnight = (iso: string) => cutoffMsFor(toIso(addDays(fromIso(iso), 1)), 0, timeZone);
      const member = sql`EXISTS (SELECT 1 FROM members m WHERE m.user_id = a.created_by AND m.organization_id = ${org})`;
      const kind = sql`CASE WHEN a.created_by IS NULL THEN 'system' WHEN ${member} THEN 'staff' ELSE 'customer' END`;
      // Someone who is not staff is a customer, so their email is contact detail too.
      const email = hideContact ? sql`CASE WHEN ${member} THEN coalesce(u.email, '') ELSE '' END` : sql`coalesce(u.email, '')`;
      const [at, row] = q.cursor?.split(":").map(Number) ?? [];
      const found = await db.all<Raw>(sql`SELECT a.rowid AS n, a.id, a.type, a.created_at, a.data, u.name AS actor_name, ${kind} AS actor_kind
        FROM order_activity a LEFT JOIN users u ON u.id = a.created_by
        WHERE a.order_id = ${orderId} AND a.organization_id = ${org}
          ${q.type ? sql`AND a.type = ${q.type}` : sql``}
          ${seePayments ? sql`` : sql`AND a.type NOT IN ${PAYMENT_ACTIVITY}`}
          ${q.by ? sql`AND ${kind} = ${q.by}` : sql``}
          ${q.q ? sql`AND instr(lower(a.type || ' ' || ${searched} || ' ' || coalesce(u.name, '') || ' ' || ${email}), ${q.q.toLowerCase()}) > 0` : sql``}
          ${q.from ? sql`AND a.created_at >= ${midnight(q.from)}` : sql``}
          ${q.to ? sql`AND a.created_at < ${midnight(toIso(addDays(fromIso(q.to), 1)))}` : sql``}
          ${at !== undefined && row !== undefined ? sql`AND (a.created_at < ${at} OR (a.created_at = ${at} AND a.rowid < ${row}))` : sql``}
        ORDER BY a.created_at DESC, a.rowid DESC LIMIT ${ACTIVITY_PAGE + 1}`);
      const page = found.slice(0, ACTIVITY_PAGE);
      const last = page.at(-1);
      return {
        rows: page.map((a) => ({ id: a.id as string, type: a.type as string, createdAt: a.created_at as number, actorName: a.actor_name as string | null, actorKind: a.actor_kind as ActorKind, data: a.data ? (JSON.parse(a.data as string) as ActivityData) : null })).map((a) => (hideContact ? withoutAddresses(a) : a)),
        next: found.length > ACTIVITY_PAGE && last ? `${last.created_at}:${last.n}` : null,
      };
    },

    async get(id: string, seePayments = false, seeInquiry = false): Promise<OrderDetail | null> {
      const [r] = await db.all<Raw>(sql`${select(await today())} WHERE o.id = ${id} AND o.organization_id = ${org}`);
      if (!r) return null;
      const t = await today();
      const [labels, deliveries, activity, others, pauseLimits, items, inquiries] = await Promise.all([
        timeLabels(),
        db.all<Raw>(sql`SELECT d.id, d.date, d.status, d.cutoff_at, d.makeup_for, d.holiday_id, d.address_id, d.address_text, h.name AS holiday_name FROM deliveries d
          LEFT JOIN holidays h ON h.id = d.holiday_id AND h.organization_id = d.organization_id WHERE d.order_id = ${id} AND d.organization_id = ${org} ORDER BY d.date`),
        this.activityPage(id, {}, seePayments),
        db.all<Raw>(sql`${select(t)} WHERE o.customer_id = ${r.customer_id} AND o.organization_id = ${org} AND o.id <> ${id} ORDER BY o.created_at DESC LIMIT 10`),
        createSettingsService(db, org, now).pauseLimits(),
        db.all<{ name: string; count: number }>(sql`SELECT name, count(*) AS count FROM meal_size_items
          WHERE meal_size_id = ${r.meal_size_id} AND organization_id = ${org} GROUP BY name ORDER BY min(sort_order)`),
        seeInquiry
          ? db.all<OrderInquiry>(sql`SELECT i.id, i.name, i.stage, u.name AS ownerName, i.next_follow_up_at AS followUpAt
              FROM inquiries i LEFT JOIN users u ON u.id = i.owner_id WHERE i.order_id = ${id} AND i.organization_id = ${org} LIMIT 1`)
          : [],
      ]);
      const row = toRow(r, labels);
      const waiting = row.status !== "cancelled" && (row.paymentStatus === "unpaid" || row.paymentStatus === "partial");
      return {
        ...row,
        others: others.map((x) => ({ id: x.id as string, planName: x.plan_name as string, startDate: x.start_date as string, lastDate: x.last_date as string | null, days: x.days as number, status: x.status as string, paymentStatus: x.payment_status as string, later: (x.created_at as number) > (r.created_at as number) })),
        pauseLimits,
        items,
        inquiry: inquiries[0] ?? null,
        earnCoins: waiting ? (await createCoinService(db, org, now).earnOn(r.total as number, r.vat_bps as number)).coins : 0,
        pricePerDayAed: (r.price_per_day as number) / 100,
        discountAed: (r.discount as number) / 100,
        discountPct: r.discount_pct as number,
        addressText: r.address_text as string | null,
        deliveryWeekdays: weekdaysOf(r.delivery_weekdays),
        deliverySlot: r.delivery_slot as string | null,
        notes: r.notes as string | null,
        customerPhone: r.customer_phone as string | null,
        customerEmail: r.customer_email as string | null,
        ownerId: r.owner_id as string | null,
        addressId: r.address_id as string | null,
        updatedAt: r.updated_at as number,
        deliveries: deliveries.map((d) => ({ id: d.id as string, date: d.date as string, status: d.status as string, cutoffAt: d.cutoff_at as number, makeupFor: d.makeup_for as string | null, holidayId: d.holiday_id as string | null, holidayName: d.holiday_name as string | null, addressId: d.address_id as string | null, addressText: d.address_text as string | null })),
        activity: activity.rows,
        activityNext: activity.next,
      };
    },

    async mealSizes(): Promise<SellableMealSize[]> {
      return (await sellable()).map((m) => ({
        id: m.id,
        planKey: m.plan_key,
        planName: m.plan_name,
        tier: m.tier,
        sizeName: m.size_name,
        scale: m.scale,
        meals: m.meals,
        name: m.name,
        description: m.description,
        times: m.times,
        rule: m.rule,
        priceAed: m.prices[pickKey(m.times, allTimes(m.times))] / 100,
        prices: Object.fromEntries(Object.entries(m.prices).map(([key, fils]) => [key, fils / 100])),
      }));
    },

    /** Price a meal size on the server: the client never sends money or a day count. Null when it or the pick cannot be sold. */
    async quote(mealSizeId: string, pick: PeriodPick, meals: string[], coupon?: { code: string; customerId: string }) {
      const [list, kitchen] = await Promise.all([periods(), rulesNow()]);
      const sold = resolvePick(list, pick, kitchen);
      return sold && !passed(sold, pick.start, kitchen) ? priceFor(mealSizeId, sold, meals, coupon) : null;
    },

    /** Today's total in AED and saving (percent x100) for several picks, read once; null where that pick is not sold. */
    async prices(picks: { plan: string; portion: string; meals: string; period?: string | null; set?: string | null; count?: number | null; start?: string | null; end?: string | null }[]): Promise<({ totalAed: number; savePct: number } | null)[]> {
      const discounts = createDiscountService(db, org);
      const [sizes, rules, maxPct, onSale, kitchen] = await Promise.all([sellable(), discounts.active(await today()), discounts.cap(), periods(), rulesNow()]);
      return picks.map((p) => {
        const m = sizes.find((s) => s.plan_key === p.plan && s.tier === p.portion);
        const meals = p.meals.split(",");
        const sold = resolvePick(onSale, { period: p.period ?? undefined, set: p.set ?? undefined, count: p.count ?? undefined, start: p.start ?? undefined, end: p.end ?? undefined }, kitchen);
        if (!m || !sold || passed(sold, p.start ?? undefined, kitchen) || !isValidPick(m.times, meals, m.rule)) return null;
        const price = priceOrder(m.prices[pickKey(m.times, meals)], sold.days, rules, { periodId: sold.period.id, mealSizeId: m.id, maxPct });
        return { totalAed: price.total / 100, savePct: price.discountPct };
      });
    },

    /** `waiting`: a customer's own order. It has no delivery days, so nothing is cooked until it starts; a prepaid order made by staff waits the same way. */
    async create(input: CreateOrderInput, actor: Actor, { waiting = false } = {}): Promise<OrderResult> {
      const [list, kitchen] = await Promise.all([periods(), rulesNow()]);
      const sold = resolvePick(list, { period: input.periodId, set: setKey(input.weekdays), count: input.count, start: input.startDate, end: input.endDate }, kitchen);
      if (!sold) return { ok: false, code: "invalid" };
      const rules = orderRules(kitchen, sold.codes);
      const start = fromIso(input.startDate);
      if (!isDeliveryDay(start, rules)) return { ok: false, code: "invalid" };
      if (start < startWindow(new Date(now()), rules).earliest) return { ok: false, code: "start_too_soon" };
      const [customer] = await db.all<{ id: string }>(sql`SELECT id FROM customers WHERE id = ${input.customerId} AND organization_id = ${org}`);
      if (!customer) return { ok: false, code: "not_found" };
      const price = await priceFor(input.mealSizeId, sold, input.meals, input.couponCode ? { code: input.couponCode, customerId: input.customerId } : undefined);
      if (!price) return { ok: false, code: "invalid" };
      if (price.refused) return { ok: false, ...price.refused };
      // Only a slot the kitchen offers today; none offered means no slot is kept.
      const slots = await createSettingsService(db, org, now).deliverySlots();
      if (input.deliverySlot && !slots.includes(input.deliverySlot)) return { ok: false, code: "invalid" };
      const deliverySlot = slots.length ? (input.deliverySlot ?? null) : null;

      const [address] = await db.all<Raw>(sql`SELECT id, building, street, area, emirate, instructions FROM customer_addresses
        WHERE customer_id = ${input.customerId} AND organization_id = ${org} ${input.addressId ? sql`AND id = ${input.addressId}` : sql`AND is_default = 1`}`);
      if (input.addressId && !address) return { ok: false, code: "invalid" };
      const addressText = address ? addressTextOf(address) : null;

      let leadOwner: string | null = null;
      if (input.inquiryId) {
        const [lead] = await db.all<{ customer_id: string | null; order_status: string | null; owner_id: string | null }>(sql`SELECT i.customer_id, i.owner_id, o.status AS order_status
          FROM inquiries i LEFT JOIN orders o ON o.id = i.order_id WHERE i.id = ${input.inquiryId} AND i.organization_id = ${org}`);
        if (!lead || lead.customer_id !== input.customerId) return { ok: false, code: "invalid" };
        // TiffinGrab's rule: a lead whose order is still running, or waiting to start, is not converted twice.
        if (lead.order_status === "active" || lead.order_status === "pending") return { ok: false, code: "already_converted" };
        leadOwner = lead.owner_id;
      }

      const dates = deliveryDates(input.startDate, sold.days, rules);
      const picked = leadOwner ?? (await createOwnerService(db, org, now).assign("order", actor));
      // With no owner rule the actor is picked, and a customer never owns their own order.
      const ownerId = waiting && picked === actor.userId ? null : picked;
      const payBy = input.payBy ?? "cash";
      const pending = waiting || payBy === "prepaid";
      const id = newId("ord");
      const at = now();
      // Coins come off last, after every discount and the coupon (`price.total` is after it); the server picks how many.
      const spend = input.useCoins ? await createCoinService(db, org, now).usable(input.customerId, price.total) : { coins: 0, discount: 0 };
      const total = price.total - spend.discount;
      const vatBps = await createSettingsService(db, org, now).vatBps();
      // A customer may have many orders, but the same one again while the first waits unpaid is a second tap. Checked in the write.
      const free = waiting ? sql`NOT EXISTS (SELECT 1 FROM orders WHERE organization_id = ${org} AND customer_id = ${input.customerId} AND status = 'pending' AND payment_status = 'unpaid'
        AND meal_size_id = ${input.mealSizeId} AND meals = ${price.meals} AND start_date = ${input.startDate} AND days = ${sold.days} AND delivery_weekdays = ${JSON.stringify(sold.codes)})` : sql`1 = 1`;
      const insert = sql`INSERT INTO orders (id, created_at, created_by, updated_at, updated_by, organization_id, customer_id, plan_key, tier, meals, days, delivery_weekdays, start_date,
            price_per_day, discount_pct, discount, total, coins_used, coin_discount, coupon_id, coupon_code, coupon_discount, status, payment_status, address_id, address_text, notes, source, owner_id, meal_size_id, vat_bps, delivery_slot, pay_by)
          SELECT ${id}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${input.customerId}, ${price.planKey}, ${price.tier}, ${price.meals}, ${sold.days}, ${JSON.stringify(sold.codes)},
            ${input.startDate}, ${price.pricePerDay}, ${price.discountPct}, ${price.discount}, ${total}, ${spend.coins}, ${spend.discount}, ${price.coupon?.id ?? null}, ${price.coupon?.code ?? null}, ${price.couponOff}, ${pending ? "pending" : "active"}, 'unpaid', ${(address?.id as string) ?? null}, ${addressText}, ${input.notes ?? null}, ${waiting ? "website" : "staff"}, ${ownerId}, ${input.mealSizeId}, ${vatBps}, ${deliverySlot}, ${payBy}
          WHERE ${free}`;
      const created = activity(id, actor, "created", { plan: price.planKey, tier: price.tier, meals: price.meals, period: sold.period.label, days: sold.days, start: input.startDate, total, discount: price.discount, coupon: price.coupon?.code ?? null, couponDiscount: price.couponOff, coins: spend.coins, inquiry: input.inquiryId ?? null, slot: deliverySlot });
      const coins = spend.coins ? coinSpend(org, input.customerId, id, spend.coins, { userId: actor.userId, at, when: free }) : null;
      const use = price.coupon ? couponUse(org, price.coupon.id, input.customerId, id, { userId: actor.userId, at, when: free }) : null;
      // Each guard comes first in the batch; they raise one message, so `failed` finds out which one it was.
      const guards = [...(use ? [use.guard] : []), ...(coins ? [coins.guard] : [])];
      // The guards fail the whole batch when another order took the coins or the coupon's last use since they were read.
      const write = async (statements: Parameters<typeof atomic>[1]) => {
        try {
          return await atomic(db, (q) => [...guards, ...statements(q), ...(coins ? [coins.entry] : []), ...(use ? [use.entry] : [])]);
        } catch (e) {
          for (let x = e as { message?: string; cause?: unknown } | undefined; x; x = x.cause as typeof x) if (guards.length && /malformed JSON/i.test(x.message ?? "")) return null;
          throw e;
        }
      };
      const failed = async (): Promise<OrderResult> => {
        if (price.coupon) {
          // The same judge as before the write, on what the batch just saw.
          const again = await createCouponService(db, org, now).check(price.coupon.code, input.customerId, { gross: price.gross, discount: price.discount, total: price.subtotal }, await createDiscountService(db, org).cap(), await today());
          if (!again.ok) return { ok: false, code: again.code, ...(again.minOrder ? { minAed: again.minOrder / 100 } : {}) };
          if (!coins) return { ok: false, code: "coupon_limit" };
        }
        return { ok: false, code: "coins_changed" };
      };
      // They ordered: nothing is left to follow up. Only when this order was written.
      const dropDraft = sql`DELETE FROM checkout_drafts WHERE organization_id = ${org} AND customer_id = ${input.customerId} AND EXISTS (SELECT 1 FROM orders WHERE id = ${id})`;
      if (waiting) {
        const made = await write(() => [insert, { onlyIfPreviousChanged: 1 as const, query: created }, dropDraft]);
        if (!made) return failed();
        return changedRows(made[guards.length]) ? { ok: true, id } : { ok: false, code: "already_waiting" };
      }
      const made = await write(() => [
        insert,
        ...(pending
          ? []
          : [
              ...dates.map(
                (d) => sql`INSERT INTO deliveries (id, created_at, created_by, updated_at, updated_by, organization_id, order_id, date, status, cutoff_at)
                  VALUES (${newId("dlv")}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${id}, ${d}, 'scheduled', ${cutoffAt(d, rules)})`,
              ),
              emailStmt({ org, event: "order_created", key: `order_created:${id}`, customerId: input.customerId, at, vars: { planName: price.planName, days: sold.days, startDate: input.startDate, total } }),
            ]),
        created,
        dropDraft,
        ...(input.inquiryId
          ? [
              sql`UPDATE inquiries SET stage = 'converted', order_id = ${id}, next_follow_up_at = NULL, updated_at = ${at}, updated_by = ${actor.userId}
                WHERE id = ${input.inquiryId} AND organization_id = ${org}`,
              sql`INSERT INTO inquiry_activity (id, created_at, created_by, organization_id, inquiry_id, type, data)
                VALUES (${newId("iac")}, ${at}, ${actor.userId}, ${org}, ${input.inquiryId}, 'converted', ${JSON.stringify({ orderId: id, total })})`,
            ]
          : []),
      ]);
      return made ? { ok: true, id } : failed();
    },

    async setNotes(orderId: string, notes: string | null, actor: Actor): Promise<OrderResult> {
      const [o] = await db.all<{ notes: string | null }>(sql`SELECT notes FROM orders WHERE id = ${orderId} AND organization_id = ${org}`);
      if (!o) return { ok: false, code: "not_found" };
      if (o.notes === notes) return { ok: true, id: orderId };
      await atomic(db, () => [
        sql`UPDATE orders SET notes = ${notes}, updated_at = ${now()}, updated_by = ${actor.userId} WHERE id = ${orderId} AND organization_id = ${org}`,
        activity(orderId, actor, "notes_changed", {}),
      ]);
      return { ok: true, id: orderId };
    },

    /** Points a live order at one of its customer's saved addresses. The link and the text change together, so kitchen and dispatch agree. */
    async setAddress(orderId: string, addressId: string, actor: Actor): Promise<OrderResult> {
      const [o] = await db.all<{ customer_id: string; address_id: string | null; address_text: string | null }>(
        sql`SELECT customer_id, address_id, address_text FROM orders WHERE id = ${orderId} AND organization_id = ${org} AND status IN ('pending', 'active')`,
      );
      if (!o) return { ok: false, code: "not_found" };
      const [address] = await db.all<Raw>(sql`SELECT building, street, area, emirate, instructions FROM customer_addresses
        WHERE id = ${addressId} AND customer_id = ${o.customer_id} AND organization_id = ${org}`);
      if (!address) return { ok: false, code: "invalid" };
      const text = addressTextOf(address);
      if (o.address_id === addressId && o.address_text === text) return { ok: true, id: orderId };
      await atomic(db, () => [
        // Days past their cut-off are already being cooked: they keep the old address.
        sql`UPDATE deliveries SET address_id = ${o.address_id}, address_text = ${o.address_text} WHERE order_id = ${orderId} AND organization_id = ${org} AND address_text IS NULL AND cutoff_at <= ${now()}`,
        sql`UPDATE orders SET address_id = ${addressId}, address_text = ${text}, updated_at = ${now()}, updated_by = ${actor.userId} WHERE id = ${orderId} AND organization_id = ${org}`,
        activity(orderId, actor, "address_changed", { from: o.address_text, to: text }),
      ]);
      return { ok: true, id: orderId };
    },

    /** Sends one delivery day to another of the customer's saved addresses; null puts it back on the order's. */
    async setDayAddress(orderId: string, date: string, addressId: string | null, actor: Actor): Promise<OrderResult> {
      const [d] = await db.all<{ id: string; cutoff_at: number; customer_id: string; address_text: string | null }>(
        sql`SELECT d.id, d.cutoff_at, d.address_text, o.customer_id FROM deliveries d JOIN orders o ON o.id = d.order_id
          WHERE d.order_id = ${orderId} AND d.date = ${date} AND d.organization_id = ${org} AND d.status = 'scheduled' AND o.status = 'active'`,
      );
      if (!d) return { ok: false, code: "not_found" };
      if (now() >= d.cutoff_at) return { ok: false, code: "too_late" };
      let text: string | null = null;
      if (addressId) {
        const [address] = await db.all<Raw>(sql`SELECT building, street, area, emirate, instructions FROM customer_addresses
          WHERE id = ${addressId} AND customer_id = ${d.customer_id} AND organization_id = ${org}`);
        if (!address) return { ok: false, code: "invalid" };
        text = addressTextOf(address);
      }
      if (d.address_text === text) return { ok: true, id: orderId };
      const [upd] = await atomic(db, () => [
        sql`UPDATE deliveries SET address_id = ${addressId}, address_text = ${text}, updated_at = ${now()}, updated_by = ${actor.userId} WHERE id = ${d.id} AND status = 'scheduled' AND cutoff_at > ${now()}`,
        { onlyIfPreviousChanged: 1 as const, query: activity(orderId, actor, "day_address_changed", { date, from: d.address_text, to: text }) },
      ]);
      return changedRows(upd) ? { ok: true, id: orderId } : { ok: false, code: "too_late" };
    },

    /** Flags an order to watch, or takes the flag off with null. A new note keeps the flag's first time. */
    async setLookout(orderId: string, flag: { note: string | null } | null, actor: Actor): Promise<OrderResult> {
      const [o] = await db.all<{ lookout_at: number | null; lookout_note: string | null }>(sql`SELECT lookout_at, lookout_note FROM orders WHERE id = ${orderId} AND organization_id = ${org}`);
      if (!o) return { ok: false, code: "not_found" };
      if (flag ? o.lookout_at !== null && o.lookout_note === flag.note : o.lookout_at === null) return { ok: true, id: orderId };
      const at = now();
      await atomic(db, () => [
        flag
          ? sql`UPDATE orders SET lookout_note = ${flag.note}, lookout_at = coalesce(lookout_at, ${at}), lookout_by = coalesce(lookout_by, ${actor.userId}), updated_at = ${at}, updated_by = ${actor.userId} WHERE id = ${orderId} AND organization_id = ${org}`
          : sql`UPDATE orders SET lookout_note = NULL, lookout_at = NULL, lookout_by = NULL, updated_at = ${at}, updated_by = ${actor.userId} WHERE id = ${orderId} AND organization_id = ${org}`,
        activity(orderId, actor, flag ? "lookout_on" : "lookout_off", flag ? { note: flag.note } : {}),
      ]);
      return { ok: true, id: orderId };
    },

    async setOwner(orderId: string, userId: string | null, actor: Actor): Promise<OrderResult> {
      const [o] = await db.all<{ owner_id: string | null; name: string | null }>(
        sql`SELECT o.owner_id, u.name FROM orders o LEFT JOIN users u ON u.id = o.owner_id WHERE o.id = ${orderId} AND o.organization_id = ${org}`,
      );
      if (!o) return { ok: false, code: "not_found" };
      const next = userId ? (await createOwnerService(db, org, now).staff()).find((s) => s.id === userId) : null;
      if (next === undefined) return { ok: false, code: "invalid" };
      if (o.owner_id === userId) return { ok: true, id: orderId };
      await atomic(db, () => [
        sql`UPDATE orders SET owner_id = ${userId}, updated_at = ${now()}, updated_by = ${actor.userId} WHERE id = ${orderId} AND organization_id = ${org}`,
        activity(orderId, actor, "owner_changed", { from: o.name, to: next?.name ?? null }),
      ]);
      return { ok: true, id: orderId };
    },

    /** Changes the delivery time slot of a live order; null clears it. */
    async setSlot(orderId: string, slot: string | null, actor: Actor): Promise<OrderResult> {
      if (slot && !(await createSettingsService(db, org, now).deliverySlots()).includes(slot)) return { ok: false, code: "invalid" };
      const [o] = await db.all<{ delivery_slot: string | null }>(sql`SELECT delivery_slot FROM orders WHERE id = ${orderId} AND organization_id = ${org} AND status IN ('pending', 'active')`);
      if (!o) return { ok: false, code: "not_found" };
      if (o.delivery_slot === slot) return { ok: true, id: orderId };
      await atomic(db, () => [
        sql`UPDATE orders SET delivery_slot = ${slot}, updated_at = ${now()}, updated_by = ${actor.userId} WHERE id = ${orderId} AND organization_id = ${org}`,
        activity(orderId, actor, "slot_changed", { from: o.delivery_slot, to: slot }),
      ]);
      return { ok: true, id: orderId };
    },

    /** Books the delivery days of a waiting order, from the day asked for or the earliest still open. A prepaid order is refused until it is paid in full. No actor: a card payment started it. */
    async start(orderId: string, actor: Actor | null): Promise<OrderResult> {
      const by = actor?.userId ?? null;
      const [o] = await db.all<Raw>(sql`SELECT o.status, o.customer_id, o.days, o.start_date, o.total, o.delivery_weekdays, o.pay_by, o.payment_status, coalesce(p.name, o.plan_key) AS plan_name
        FROM orders o LEFT JOIN plans p ON p.organization_id = o.organization_id AND p.key = o.plan_key
        WHERE o.id = ${orderId} AND o.organization_id = ${org}`);
      if (!o || o.status !== "pending") return { ok: false, code: "not_found" };
      if (awaitsPayment({ status: o.status, payBy: o.pay_by as string | null, paymentStatus: o.payment_status as string, total: o.total as number })) return { ok: false, code: "awaits_payment" };
      const rules = orderRules(await rulesNow(), weekdaysOf(o.delivery_weekdays));
      const earliest = toIso(startWindow(new Date(now()), rules).earliest);
      const asked = o.start_date as string;
      const dates = deliveryDates(asked > earliest ? asked : earliest, o.days as number, rules);

      const at = now();
      // Every row is written only while the order still waits, and the last statement ends the wait.
      // A refund may land after the read above, so what is owed is checked again here.
      const ready = sql`status = 'pending' AND (pay_by IS NOT 'prepaid' OR ${owedOf(orderId)} <= 0)`;
      const waiting = sql`EXISTS (SELECT 1 FROM orders WHERE id = ${orderId} AND organization_id = ${org} AND ${ready})`;
      const results = await atomic(db, () => [
        ...dates.map(
          (d) => sql`INSERT INTO deliveries (id, created_at, created_by, updated_at, updated_by, organization_id, order_id, date, status, cutoff_at)
            SELECT ${newId("dlv")}, ${at}, ${by}, ${at}, ${by}, ${org}, ${orderId}, ${d}, 'scheduled', ${cutoffAt(d, rules)} WHERE ${waiting}`,
        ),
        emailStmt({ org, event: "order_created", key: `order_created:${orderId}`, customerId: o.customer_id as string, at, vars: { planName: o.plan_name as string, days: o.days as number, startDate: dates[0], total: o.total as number }, guard: waiting }),
        sql`${activity(orderId, actor, "started", { start: dates[0] })} WHERE ${waiting}`,
        sql`UPDATE orders SET status = 'active', start_date = ${dates[0]}, updated_at = ${at}, updated_by = ${by}
          WHERE id = ${orderId} AND organization_id = ${org} AND ${ready}`,
      ]);
      return changedRows(results.at(-1)) ? { ok: true, id: orderId } : { ok: false, code: "not_found" };
    },

    /**
     * Moves the start of a plan none of whose days has reached its cut-off. A running order's days are laid out again from
     * the new date, so pauses and moves are gone; a waiting order has no days yet and only takes the date.
     */
    async setStartDate(orderId: string, start: string, actor: Actor): Promise<OrderResult> {
      const [o] = await db.all<Raw>(sql`SELECT status, days, start_date, delivery_weekdays FROM orders WHERE id = ${orderId} AND organization_id = ${org} AND status IN ('pending', 'active')`);
      if (!o) return { ok: false, code: "not_found" };
      const at = now();
      const passed = sql`EXISTS (SELECT 1 FROM deliveries WHERE order_id = ${orderId} AND cutoff_at <= ${at})`;
      const [gone] = await db.all<{ n: number }>(sql`SELECT ${passed} AS n`);
      if (gone?.n) return { ok: false, code: "too_late" };
      const rules = orderRules(await rulesNow(), weekdaysOf(o.delivery_weekdays));
      if (!isDeliveryDay(fromIso(start), rules)) return { ok: false, code: "invalid" };
      if (fromIso(start) < startWindow(new Date(at), rules).earliest) return { ok: false, code: "start_too_soon" };
      if (o.start_date === start) return { ok: true, id: orderId };

      const running = o.status === "active";
      const dates = running ? deliveryDates(start, o.days as number, rules) : [];
      if (running) {
        const taken = await takenDays(orderId, start);
        if (dates.some((d) => taken.has(d))) return { ok: false, code: "overlap" };
      }
      // The first write repeats what was read; the rest happen only if it took, which its stamp shows.
      const unchanged = (await judgedPauses(orderId)).unchanged;
      const mine = sql`EXISTS (SELECT 1 FROM orders WHERE id = ${orderId} AND start_date = ${start} AND updated_at = ${at} AND updated_by = ${actor.userId})`;
      const [upd] = await atomic(db, () => [
        sql`UPDATE orders SET start_date = ${start}, updated_at = ${at}, updated_by = ${actor.userId}
          WHERE id = ${orderId} AND organization_id = ${org} AND status = ${o.status} AND start_date = ${o.start_date} AND NOT ${passed} AND ${unchanged}`,
        ...(running ? [sql`DELETE FROM deliveries WHERE order_id = ${orderId} AND organization_id = ${org} AND ${mine}`] : []),
        ...dates.map(
          (d) => sql`INSERT INTO deliveries (id, created_at, created_by, updated_at, updated_by, organization_id, order_id, date, status, cutoff_at)
            SELECT ${newId("dlv")}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${orderId}, ${d}, 'scheduled', ${cutoffAt(d, rules)} WHERE ${mine}`,
        ),
        sql`${activity(orderId, actor, "start_changed", { from: o.start_date as string, to: start })} WHERE ${mine}`,
      ]);
      return changedRows(upd) ? { ok: true, id: orderId } : { ok: false, code: "not_found" };
    },

    /**
     * Where a day may be moved: any kitchen delivery day, not only the plan's weekdays, that is still open,
     * has no delivery of this customer yet, and is at most the move window (an app setting, 30 days to start) past the plan's last one.
     * `replacing` is a paused day being moved again: its present add-back day is left out of all of that.
     */
    async moveTargets(orderId: string, replacing: string | null = null): Promise<string[]> {
      const [rules, windowDays] = await Promise.all([rulesNow(), createSettingsService(db, org, now).moveWindowDays()]);
      const rows = await db.all<{ date: string; status: string }>(sql`SELECT date, status FROM deliveries WHERE order_id = ${orderId} AND organization_id = ${org} AND id NOT IN ${makeupsOf(replacing)}`);
      const last = rows.filter((r) => r.status !== "cancelled").map((r) => r.date).sort().at(-1);
      if (!last) return [];
      const first = await today();
      const used = new Set([...rows.map((r) => r.date), ...(await takenDays(orderId, first))]);
      const end = toIso(addDays(fromIso(last), windowDays));
      const out: string[] = [];
      for (let d = nextDeliveryAfter(first, rules); d <= end; d = nextDeliveryAfter(d, rules)) if (!used.has(d) && now() < cutoffAt(d, rules)) out.push(d);
      return out;
    },

    /**
     * Pause one day before its cut-off; the day is added back after the last delivery. `limited` holds a
     * customer to the kitchen's pause limits.
     */
    async pauseDay(orderId: string, date: string, actor: Actor, { limited = false, retry = true, to }: { limited?: boolean; retry?: boolean; to?: string } = {}): Promise<OrderResult> {
      const [d] = await db.all<Raw>(sql`SELECT d.id, d.status, d.cutoff_at, o.status AS order_status, o.delivery_weekdays FROM deliveries d JOIN orders o ON o.id = d.order_id
        WHERE d.order_id = ${orderId} AND d.date = ${date} AND d.organization_id = ${org}`);
      if (!d || d.order_status !== "active" || d.status !== "scheduled") return { ok: false, code: "not_found" };
      if (now() >= (d.cutoff_at as number)) return { ok: false, code: "too_late" };
      // The write below repeats this: it goes through only while the paused days are the ones judged here.
      let unchanged = sql`1 = 1`;
      if (limited) {
        const judged = await judgedPauses(orderId);
        if (overPauseLimit(judged.rows, d.id as string, judged.limits)) return { ok: false, code: "pause_limit" };
        unchanged = judged.unchanged;
      }
      const [last] = await db.all<{ last: string }>(sql`SELECT max(date) AS last FROM deliveries WHERE order_id = ${orderId} AND status <> 'cancelled'`);
      const rules = orderRules(await rulesNow(), weekdaysOf(d!.delivery_weekdays));
      const taken = await takenDays(orderId, last!.last);
      let makeup = nextDeliveryAfter(last!.last, rules);
      while (taken.has(makeup)) makeup = nextDeliveryAfter(makeup, rules);
      const at = now();
      // A move is a pause whose make-up day the customer chooses.
      if (to !== undefined) {
        if (!(await this.moveTargets(orderId)).includes(to) || to <= date) return { ok: false, code: "bad_day" };
        makeup = to;
      }
      // The checks above were read a moment ago: the write repeats them, and the make-up day and the log line follow only if it changed the day.
      const [upd] = await atomic(db, () => [
        sql`UPDATE deliveries SET status = 'paused', updated_at = ${at}, updated_by = ${actor.userId} WHERE id = ${d.id} AND status = 'scheduled' AND cutoff_at > ${at} AND ${unchanged}`,
        {
          onlyIfPreviousChanged: 1 as const,
          // A moved delivery keeps its own address.
          query: sql`INSERT INTO deliveries (id, created_at, created_by, updated_at, updated_by, organization_id, order_id, date, status, cutoff_at, makeup_for, address_id, address_text)
            SELECT ${newId("dlv")}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${orderId}, ${makeup}, 'scheduled', ${cutoffAt(makeup, rules)}, ${d.id}, address_id, address_text FROM deliveries WHERE id = ${d.id}`,
        },
        { onlyIfPreviousChanged: 1 as const, query: activity(orderId, actor, "paused", { date, makeup }) },
      ]);
      if (changedRows(upd)) return { ok: true, id: orderId };
      // Another request paused a day in between: judge again against what it left.
      return limited && retry ? this.pauseDay(orderId, date, actor, { limited, retry: false, to }) : { ok: false, code: "not_found" };
    },

    /** A move by either door: a paused day gets a new add-back date, any other is paused onto the date. */
    async moveDay(orderId: string, date: string, to: string, actor: Actor, { limited = false } = {}): Promise<OrderResult> {
      const [day] = await db.all<{ status: string }>(sql`SELECT status FROM deliveries WHERE order_id = ${orderId} AND organization_id = ${org} AND date = ${date}`);
      if (day?.status === "paused") return this.moveMakeup(orderId, date, to, actor);
      return this.pauseDay(orderId, date, actor, { limited, to });
    },

    /** Many days at once, one at a time through the same checks; stops at the first one refused. */
    async changeDays(orderId: string, input: { pause: string[]; resume: string[] }, actor: Actor, { limited = false } = {}) {
      // Latest first to resume and earliest first to pause, so each change is judged on a settled run of days.
      const todo = [...[...input.resume].sort().reverse().map((date) => ({ date, resume: true })), ...[...input.pause].sort().map((date) => ({ date, resume: false }))];
      let done = 0;
      for (const { date, resume } of todo) {
        const res: OrderResult = resume ? await this.resumeDay(orderId, date, actor, { limited }) : await this.pauseDay(orderId, date, actor, { limited });
        if (!res.ok) return { ok: false as const, code: res.code, done };
        done++;
      }
      return { ok: true as const, done };
    },

    /** Offered dates for every day that can still move, keyed by the day. A paused day's own add-back day does not count against it. */
    async moveOptions(orderId: string): Promise<Record<string, string[]>> {
      const rows = await db.all<{ id: string; date: string; status: string; cutoffAt: number }>(sql`SELECT d.id, d.date, d.status, d.cutoff_at AS cutoffAt FROM deliveries d JOIN orders o ON o.id = d.order_id
        WHERE d.order_id = ${orderId} AND d.organization_id = ${org} AND o.status = 'active' AND d.holiday_id IS NULL AND d.status IN ('scheduled', 'paused')`);
      const open = rows.filter((r) => now() < r.cutoffAt);
      if (!open.length) return {};
      const plain = await this.moveTargets(orderId);
      return Object.fromEntries(
        await Promise.all(open.map(async (r) => [r.date, (r.status === "paused" ? await this.moveTargets(orderId, r.id) : plain).filter((d) => d > r.date)] as const)),
      );
    },

    /**
     * Gives a paused day another make-up date in one write, so a refusal or a failure leaves it as it was.
     * The day stays paused, so no pause limit applies.
     */
    async moveMakeup(orderId: string, date: string, to: string, actor: Actor): Promise<OrderResult> {
      const [d] = await db.all<Raw>(sql`SELECT d.id, d.status, d.cutoff_at, d.holiday_id, o.status AS order_status, o.delivery_weekdays FROM deliveries d JOIN orders o ON o.id = d.order_id
        WHERE d.order_id = ${orderId} AND d.date = ${date} AND d.organization_id = ${org}`);
      if (!d || d.order_status !== "active" || d.status !== "paused") return { ok: false, code: "not_found" };
      if (d.holiday_id) return { ok: false, code: "invalid" };
      if (now() >= (d.cutoff_at as number)) return { ok: false, code: "too_late" };
      if (to <= date || !(await this.moveTargets(orderId, d.id as string)).includes(to)) return { ok: false, code: "bad_day" };
      const rules = orderRules(await rulesNow(), weekdaysOf(d.delivery_weekdays));
      const at = now();
      const still = sql`EXISTS (SELECT 1 FROM deliveries WHERE id = ${d.id} AND status = 'paused' AND cutoff_at > ${at})`;
      // Read before the old make-up day goes: its own address moves with it.
      const [own] = await db.all<{ address_id: string | null; address_text: string | null }>(sql`SELECT address_id, address_text FROM deliveries WHERE makeup_for = ${d.id} AND organization_id = ${org}`);
      const [upd] = await atomic(db, () => [
        sql`UPDATE deliveries SET updated_at = ${at}, updated_by = ${actor.userId} WHERE id = ${d.id} AND status = 'paused' AND cutoff_at > ${at}`,
        // The old make-up day, with any make-up of its own. First, so the same date can be taken again.
        sql`DELETE FROM deliveries WHERE organization_id = ${org} AND ${still} AND id IN ${makeupsOf(d.id as string)}`,
        sql`INSERT INTO deliveries (id, created_at, created_by, updated_at, updated_by, organization_id, order_id, date, status, cutoff_at, makeup_for, address_id, address_text)
          SELECT ${newId("dlv")}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${orderId}, ${to}, 'scheduled', ${cutoffAt(to, rules)}, ${d.id}, ${own?.address_id ?? null}, ${own?.address_text ?? null} WHERE ${still}`,
        sql`${activity(orderId, actor, "paused", { date, makeup: to })} WHERE ${still}`,
      ]);
      return changedRows(upd) ? { ok: true, id: orderId } : { ok: false, code: "not_found" };
    },

    /** Undo a pause before the day's cut-off; its make-up day is taken off the end again. */
    async resumeDay(orderId: string, date: string, actor: Actor, { limited = false } = {}): Promise<OrderResult> {
      const [d] = await db.all<Raw>(sql`SELECT id, status, cutoff_at, holiday_id FROM deliveries WHERE order_id = ${orderId} AND date = ${date} AND organization_id = ${org}`);
      if (!d || d.status !== "paused") return { ok: false, code: "not_found" };
      if (d.holiday_id) return { ok: false, code: "invalid" };
      if (now() >= (d.cutoff_at as number)) return { ok: false, code: "too_late" };
      let unchanged = sql`1 = 1`;
      if (limited) {
        const judged = await judgedPauses(orderId);
        if (splitsOverLimit(judged.rows, d.id as string, judged.limits)) return { ok: false, code: "pause_limit" };
        unchanged = judged.unchanged;
      }
      const at = now();
      const [upd] = await atomic(db, () => [
        sql`UPDATE deliveries SET status = 'scheduled', updated_at = ${at}, updated_by = ${actor.userId} WHERE id = ${d.id} AND status = 'paused' AND cutoff_at > ${at} AND ${unchanged}`,
        { onlyIfPreviousChanged: 1 as const, query: activity(orderId, actor, "resumed", { date }) },
        // A make-up day that was itself paused has its own make-up: they all came from this day. Only after the update above changed the day.
        sql`DELETE FROM deliveries WHERE organization_id = ${org} AND changes() = 1 AND id IN ${makeupsOf(d.id as string)}`,
      ]);
      return changedRows(upd) ? { ok: true, id: orderId } : { ok: false, code: "not_found" };
    },

    /**
     * The kitchen closes on `date`: every delivery booked on it is paused and added back at the end
     * of its order. Returns the statements for the holiday's own batch, so both happen or neither.
     */
    // shortcut: four statements per booking, so about 240 bookings on one date reach D1's per-request
    // query limit (the add then fails whole). Move to set statements over json_each before that.
    async closeDay(date: string, holidayId: string, actor: Actor): Promise<SQL[]> {
      const rules = await rulesNow();
      if (date < toIso(startWindow(new Date(now()), rules).today)) return [];
      const closed = { ...rules, holidays: [...rules.holidays, date] };
      const hit = sql`d.organization_id = ${org} AND d.date = ${date} AND d.status = 'scheduled' AND o.status = 'active'`;
      // Read for the whole day at once: a read per booking would use up the query limit.
      const [booked, lasts, others] = await Promise.all([
        db.all<{ id: string; order_id: string; customer_id: string; delivery_weekdays: string | null }>(sql`
          SELECT d.id, d.order_id, o.customer_id, o.delivery_weekdays FROM deliveries d JOIN orders o ON o.id = d.order_id WHERE ${hit}`),
        db.all<{ order_id: string; last: string }>(sql`SELECT order_id, max(date) AS last FROM deliveries
          WHERE status <> 'cancelled' AND order_id IN (SELECT d.order_id FROM deliveries d JOIN orders o ON o.id = d.order_id WHERE ${hit})
          GROUP BY order_id`),
        // Days the same customer's other plans already hold.
        db.all<{ order_id: string; date: string }>(sql`SELECT d.order_id, x.date FROM deliveries d JOIN orders o ON o.id = d.order_id
          JOIN orders p ON p.customer_id = o.customer_id AND p.id <> o.id AND p.organization_id = o.organization_id AND p.status = 'active'
          JOIN deliveries x ON x.order_id = p.id AND x.status = 'scheduled' AND x.date > d.date
          WHERE ${hit}`),
      ]);
      const out: SQL[] = [];
      const at = now();
      for (const d of booked) {
        const last = lasts.find((l) => l.order_id === d.order_id)!.last;
        const days = orderRules(closed, weekdaysOf(d.delivery_weekdays));
        const taken = new Set(others.filter((x) => x.order_id === d.order_id).map((x) => x.date));
        let makeup = nextDeliveryAfter(last, days);
        while (taken.has(makeup)) makeup = nextDeliveryAfter(makeup, days);
        // The day may have been paused or cancelled since it was read: everything after the first write follows it.
        const moved = sql`EXISTS (SELECT 1 FROM deliveries WHERE id = ${d.id} AND holiday_id = ${holidayId})`;
        out.push(
          sql`UPDATE deliveries SET status = 'paused', holiday_id = ${holidayId}, updated_at = ${at}, updated_by = ${actor.userId}
            WHERE id = ${d.id} AND status = 'scheduled' AND EXISTS (SELECT 1 FROM orders WHERE id = ${d.order_id} AND status = 'active')`,
          sql`INSERT INTO deliveries (id, created_at, created_by, updated_at, updated_by, organization_id, order_id, date, status, cutoff_at, makeup_for, address_id, address_text)
            SELECT ${newId("dlv")}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${d.order_id}, ${makeup}, 'scheduled', ${cutoffAt(makeup, days)}, ${d.id}, address_id, address_text FROM deliveries
            WHERE id = ${d.id} AND ${moved}`,
          sql`${activity(d.order_id, actor, "holiday", { date, makeup })} WHERE ${moved}`,
          emailStmt({ org, event: "holiday_declared", key: `holiday_declared:${holidayId}:${d.order_id}`, customerId: d.customer_id, at, vars: { dates: [date], movedTo: [makeup] }, guard: moved }),
        );
      }
      return out;
    },

    /** The holiday is removed: days that can still be cooked come back; the rest stay as ordinary pauses. */
    async reopenDay(holidayId: string, actor: Actor): Promise<SQL[]> {
      const moved = await db.all<{ id: string; order_id: string; customer_id: string; date: string; cutoff_at: number; makeup_status: string | null }>(sql`
        SELECT d.id, d.order_id, o.customer_id, d.date, d.cutoff_at, m.status AS makeup_status
        FROM deliveries d JOIN orders o ON o.id = d.order_id LEFT JOIN deliveries m ON m.makeup_for = d.id
        WHERE d.organization_id = ${org} AND d.holiday_id = ${holidayId} AND d.status = 'paused' AND o.status = 'active'`);
      const out: SQL[] = [];
      const at = now();
      for (const d of moved) {
        // A make-up the customer has since paused already has its own make-up: leave that pair alone.
        if (at >= d.cutoff_at || (d.makeup_status !== null && d.makeup_status !== "scheduled")) continue;
        // Re-checked at write time: the make-up may have been paused since it was read.
        const free = sql`EXISTS (SELECT 1 FROM deliveries WHERE id = ${d.id} AND holiday_id = ${holidayId} AND status = 'paused')
          AND NOT EXISTS (SELECT 1 FROM deliveries WHERE makeup_for = ${d.id} AND status <> 'scheduled')`;
        out.push(
          sql`${activity(d.order_id, actor, "holiday_removed", { date: d.date })} WHERE ${free}`,
          emailStmt({ org, event: "holiday_removed", key: `holiday_removed:${holidayId}:${d.order_id}`, customerId: d.customer_id, at, vars: { dates: [d.date] }, guard: free }),
          sql`DELETE FROM deliveries WHERE makeup_for = ${d.id} AND organization_id = ${org} AND ${free}`,
          sql`UPDATE deliveries SET status = 'scheduled', updated_at = ${at}, updated_by = ${actor.userId} WHERE id = ${d.id} AND ${free}`,
        );
      }
      out.push(sql`UPDATE deliveries SET holiday_id = NULL WHERE holiday_id = ${holidayId} AND organization_id = ${org}`);
      return out;
    },

    /** Cancel: every day whose cut-off has not passed is cancelled; days already cooked stay. */
    async cancel(orderId: string, actor: Actor): Promise<OrderResult> {
      const [o] = await db.all<{ status: string; customer_id: string; plan_name: string }>(sql`SELECT o.status, o.customer_id, coalesce(p.name, o.plan_key) AS plan_name
        FROM orders o LEFT JOIN plans p ON p.organization_id = o.organization_id AND p.key = o.plan_key
        WHERE o.id = ${orderId} AND o.organization_id = ${org}`);
      if (!o || (o.status !== "active" && o.status !== "pending")) return { ok: false, code: "not_found" };
      const at = now();
      await atomic(db, () => [
        sql`UPDATE orders SET status = 'cancelled', updated_at = ${at}, updated_by = ${actor.userId} WHERE id = ${orderId} AND organization_id = ${org}`,
        sql`UPDATE deliveries SET status = 'cancelled', updated_at = ${at}, updated_by = ${actor.userId}
          WHERE order_id = ${orderId} AND organization_id = ${org} AND status <> 'cancelled' AND cutoff_at > ${at}`,
        activity(orderId, actor, "cancelled", {}),
        ...coinSync(org, orderId, at),
        ...couponSync(org, orderId, at),
        emailStmt({ org, event: "order_cancelled", key: `order_cancelled:${orderId}`, customerId: o.customer_id, at, vars: { planName: o.plan_name, waiting: o.status === "pending" } }),
      ]);
      return { ok: true, id: orderId };
    },
  };
}
