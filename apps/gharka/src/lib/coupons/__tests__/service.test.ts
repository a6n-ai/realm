import { env } from "cloudflare:test";
import type { SQL } from "drizzle-orm";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, ALL_MEALS, dayPick, days, mealSizeStmts, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { coinsEarnedOn } from "../../coins/earn";
import { createCoinService } from "../../coins/service";
import { createDiscountService } from "../../discounts/service";
import { createOrderService } from "../../orders/service";
import { createPaymentService } from "../../payments/service";
import { saveCouponSchema } from "../schemas";
import { couponUse, createCouponService } from "../service";

// Tue 8 Dec 2026, 10:00 in Dubai: the earliest start is Wed 9 Dec. Six days of msz_full are AED 540.
const NOW = Date.parse("2026-12-08T06:00:00Z");
const owner = actorOf("usr_o", "Olive", "owner");
const db = () => getDb(env);
const orders = () => createOrderService(db(), TEST_ORG, () => NOW);
const coupons = () => createCouponService(db(), TEST_ORG, () => NOW);
const STARTS = ["2026-12-09", "2026-12-16", "2026-12-23"];

beforeAll(applyMigrations);

const customer = (id: string, phone: string) =>
  env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name, phone) values (?, ?, ?, ?, ?, ?)").bind(id, NOW, NOW, TEST_ORG, id, phone);

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare("delete from coupon_uses"),
    env.DB.prepare("delete from coupons"),
    env.DB.prepare("delete from coin_entries"),
    env.DB.prepare("delete from referrals"),
    ...mealSizeStmts(NOW),
    env.DB.prepare("delete from customer_addresses"),
    env.DB.prepare("delete from customers"),
    env.DB.prepare("delete from discounts"),
    env.DB.prepare("delete from app_settings"),
    env.DB.prepare("delete from kitchen_settings"),
    env.DB.prepare("delete from users"),
    env.DB.prepare("insert into users (id, name, email, status, created_at, updated_at) values ('usr_o', 'Olive', 'o@x.io', 'active', ?, ?)").bind(NOW, NOW),
    customer("cus_a", "0501111111"),
    customer("cus_b", "0502222222"),
    customer("cus_c", "0503333333"),
  ]);
});

type Over = Partial<Parameters<typeof saveCouponSchema.parse>[0]>;
const make = async (over: Over = {}) => {
  const res = await coupons().save(saveCouponSchema.parse({ code: " save10 ", percent: 10, ...over }), owner);
  if (!res.ok) throw new Error(res.code);
  return res.id;
};
const input = (customerId: string, couponCode?: string, week = 0, useCoins = false) => ({ customerId, mealSizeId: "msz_full", meals: ALL_MEALS, ...days(6), startDate: STARTS[week]!, couponCode, useCoins });
const place = (customerId: string, couponCode?: string, week = 0, useCoins = false) => orders().create(input(customerId, couponCode, week, useCoins), owner);
const placed = async (...args: Parameters<typeof place>) => {
  const res = await place(...args);
  if (!res.ok) throw new Error(res.code);
  return res.id;
};
const live = async (couponId: string) => (await env.DB.prepare("select count(*) as n from coupon_uses where coupon_id = ? and released_at is null").bind(couponId).first<{ n: number }>())!.n;

test("a code is saved upper case and trimmed, and is unique in the kitchen", async () => {
  const id = await make();
  expect((await coupons().list())[0]).toMatchObject({ id, code: "SAVE10", pct: 1000, amount: null, used: 0, active: true });
  expect(await coupons().save(saveCouponSchema.parse({ code: "Save10", amountAed: 5 }), owner)).toEqual({ ok: false, code: "duplicate" });
  expect(await coupons().save(saveCouponSchema.parse({ id: "cpn_nope", code: "OTHER", percent: 5 }), owner)).toEqual({ ok: false, code: "not_found" });
});

test("a coupon is a percent or an amount, with dates in order", () => {
  expect(saveCouponSchema.safeParse({ code: "X1", percent: 10, amountAed: 5 }).success).toBe(false);
  expect(saveCouponSchema.safeParse({ code: "X1" }).success).toBe(false);
  expect(saveCouponSchema.safeParse({ code: "X1", percent: 10, startsOn: "2026-12-10", endsOn: "2026-12-01" }).success).toBe(false);
  expect(saveCouponSchema.safeParse({ code: "X 1", percent: 10 }).success).toBe(false);
  expect(saveCouponSchema.parse({ code: "x1", percent: 10 })).toMatchObject({ code: "X1", firstOrderOnly: false, active: true });
});

test("a percent coupon lowers the total and the order keeps the coupon and what it took off", async () => {
  const cid = await make();
  const o = await orders().get(await placed("cus_a", "save10"));
  expect(o).toMatchObject({ totalAed: 486, couponCode: "SAVE10", couponDiscountAed: 54, discountAed: 0 });
  expect(o?.activity[0]?.data).toMatchObject({ coupon: "SAVE10", couponDiscount: 5400, total: 48_600 });
  expect(await live(cid)).toBe(1);
  expect((await coupons().list())[0]!.used).toBe(1);
});

test("a fixed coupon takes its amount", async () => {
  await make({ percent: undefined, amountAed: 40 });
  expect(await orders().get(await placed("cus_a", "SAVE10"))).toMatchObject({ totalAed: 500, couponDiscountAed: 40 });
});

test("an order without a code, or with a code that is not valid, writes nothing", async () => {
  const cid = await make();
  expect(await orders().get(await placed("cus_a"))).toMatchObject({ totalAed: 540, couponCode: null, couponDiscountAed: 0 });
  expect(await place("cus_b", "NOPE")).toEqual({ ok: false, code: "coupon_unknown" });
  expect(await live(cid)).toBe(0);
});

test("each refusal says why", async () => {
  const cid = await make({ startsOn: "2026-12-10" });
  expect(await place("cus_a", "SAVE10")).toEqual({ ok: false, code: "coupon_not_started" });
  await make({ code: "OLD", endsOn: "2026-12-07" });
  expect(await place("cus_a", "OLD")).toEqual({ ok: false, code: "coupon_expired" });
  // Today is the last day it works, and the first.
  await make({ code: "TODAY", startsOn: "2026-12-08", endsOn: "2026-12-08" });
  expect((await place("cus_a", "TODAY")).ok).toBe(true);
  await make({ code: "BIG", minOrderAed: 600 });
  expect(await place("cus_b", "BIG")).toEqual({ ok: false, code: "coupon_minimum", minAed: 600 });
  await make({ code: "OFF", active: false });
  expect(await place("cus_b", "OFF")).toEqual({ ok: false, code: "coupon_unknown" });
  expect(await live(cid)).toBe(0);
});

test("a retired coupon is edited back to life by saving it active", async () => {
  const id = await make({ active: false });
  expect(await place("cus_a", "SAVE10")).toEqual({ ok: false, code: "coupon_unknown" });
  await make({ id, active: true });
  expect((await place("cus_a", "SAVE10")).ok).toBe(true);
});

test("the total limit is shared by every customer", async () => {
  await make({ maxUses: 2 });
  await placed("cus_a", "SAVE10");
  await placed("cus_b", "SAVE10");
  expect(await place("cus_c", "SAVE10")).toEqual({ ok: false, code: "coupon_limit" });
});

test("the per-customer limit holds the same customer to it", async () => {
  await make({ perCustomer: 1 });
  await placed("cus_a", "SAVE10", 0);
  expect(await place("cus_a", "SAVE10", 1)).toEqual({ ok: false, code: "coupon_used" });
  expect((await place("cus_b", "SAVE10", 0)).ok).toBe(true);
  // With no limit it can be used again.
  await make({ code: "FREE", percent: 5 });
  await placed("cus_c", "FREE", 0);
  expect((await place("cus_c", "FREE", 1)).ok).toBe(true);
});

test("first order only: refused once the customer has an order, allowed again after it is cancelled", async () => {
  await make({ firstOrderOnly: true });
  const first = await placed("cus_a", undefined, 0);
  expect(await place("cus_a", "SAVE10", 1)).toEqual({ ok: false, code: "coupon_first_order" });
  expect((await place("cus_b", "SAVE10", 0)).ok).toBe(true);
  await orders().cancel(first, owner);
  expect((await place("cus_a", "SAVE10", 1)).ok).toBe(true);
});

test("cancelling an unpaid order gives the use back; one with money on it keeps it", async () => {
  const cid = await make({ maxUses: 1 });
  const a = await placed("cus_a", "SAVE10");
  expect(await place("cus_b", "SAVE10")).toEqual({ ok: false, code: "coupon_limit" });
  await orders().cancel(a, owner);
  expect(await live(cid)).toBe(0);
  const b = await placed("cus_b", "SAVE10");
  const paid = await createPaymentService(db(), TEST_ORG, () => NOW).record({ orderId: b, amountAed: 100, method: "cash" }, owner);
  expect(paid.ok).toBe(true);
  await orders().cancel(b, owner);
  expect(await live(cid)).toBe(1);
  expect(await place("cus_c", "SAVE10")).toEqual({ ok: false, code: "coupon_limit" });
  // The order keeps what it was sold at.
  expect(await orders().get(a)).toMatchObject({ status: "cancelled", couponCode: "SAVE10", couponDiscountAed: 54 });
});

test("a refund that clears a cancelled order gives the use back", async () => {
  const cid = await make();
  const id = await placed("cus_a", "SAVE10");
  const pay = createPaymentService(db(), TEST_ORG, () => NOW);
  const paid = await pay.record({ orderId: id, amountAed: 100, method: "cash" }, owner);
  if (!paid.ok) throw new Error(paid.code);
  await orders().cancel(id, owner);
  expect(await live(cid)).toBe(1);
  await pay.refund({ id: paid.id, amountAed: 100 }, owner);
  expect(await live(cid)).toBe(0);
});

test("paying a cancelled order after its use was given back takes the use again", async () => {
  const cid = await make({ maxUses: 1 });
  const id = await placed("cus_a", "SAVE10");
  await orders().cancel(id, owner);
  expect(await live(cid)).toBe(0);
  const pay = createPaymentService(db(), TEST_ORG, () => NOW);
  expect((await pay.record({ orderId: id, amountAed: 100, method: "cash" }, owner)).ok).toBe(true);
  expect(await live(cid)).toBe(1);
  expect(await place("cus_b", "SAVE10")).toEqual({ ok: false, code: "coupon_limit" });
});

test("a fully refunded order gives the use back even when it is not cancelled, and paying again takes it", async () => {
  const cid = await make({ maxUses: 1 });
  const id = await placed("cus_a", "SAVE10");
  const pay = createPaymentService(db(), TEST_ORG, () => NOW);
  const paid = await pay.record({ orderId: id, amountAed: 100, method: "cash" }, owner);
  if (!paid.ok) throw new Error(paid.code);
  await pay.refund({ id: paid.id, amountAed: 100 }, owner);
  expect(await live(cid)).toBe(0);
  expect((await pay.record({ orderId: id, amountAed: 100, method: "cash" }, owner)).ok).toBe(true);
  expect(await live(cid)).toBe(1);
});

test("two orders at once cannot both take the last use", async () => {
  const cid = await make({ maxUses: 1 });
  const made = await Promise.all([place("cus_a", "SAVE10"), place("cus_b", "SAVE10")]);
  expect(made.filter((m) => m.ok)).toHaveLength(1);
  expect(made.find((m) => !m.ok)).toEqual({ ok: false, code: "coupon_limit" });
  expect(await live(cid)).toBe(1);
  expect((await env.DB.prepare("select count(*) as n from orders").first<{ n: number }>())!.n).toBe(1);
});

test("two orders at once by one customer cannot both pass a per-customer limit", async () => {
  await make({ perCustomer: 1 });
  const made = await Promise.all([place("cus_a", "SAVE10", 0), place("cus_a", "SAVE10", 1)]);
  expect(made.filter((m) => m.ok)).toHaveLength(1);
  expect(made.find((m) => !m.ok)).toEqual({ ok: false, code: "coupon_used" });
});

test("the write's own guard fails the whole batch when the limit was taken after the check", async () => {
  const cid = await make({ maxUses: 1 });
  await placed("cus_a", "SAVE10");
  const use = couponUse(TEST_ORG, cid, "cus_b", "ord_late", { userId: "usr_o", at: NOW });
  await expect(env.DB.batch([env.DB.prepare("select 1"), ...[use.guard, use.entry].map((q) => prepared(q))])).rejects.toThrow(/malformed JSON/i);
  expect(await live(cid)).toBe(1);
});

test("the guard ignores a use that was given back, and a retired coupon fails it", async () => {
  const cid = await make({ maxUses: 1 });
  await env.DB.prepare("insert into coupon_uses (id, created_at, organization_id, coupon_id, customer_id, order_id, released_at) values ('cpu_x', ?, ?, ?, 'cus_a', 'ord_gone', ?)").bind(NOW, TEST_ORG, cid, NOW).run();
  const ok = couponUse(TEST_ORG, cid, "cus_b", "ord_late", { userId: "usr_o", at: NOW });
  await env.DB.batch([prepared(ok.guard)]);
  await env.DB.prepare("update coupons set active = 0").run();
  await expect(env.DB.batch([prepared(ok.guard)])).rejects.toThrow(/malformed JSON/i);
});

// Runs a drizzle SQL through D1 directly, the way `atomic` does.
function prepared(q: SQL) {
  const compiled = (db() as unknown as { dialect: { sqlToQuery: (q: SQL) => { sql: string; params: unknown[] } } }).dialect.sqlToQuery(q);
  return env.DB.prepare(compiled.sql).bind(...compiled.params);
}

test("the coupon comes off after the automatic discounts and the two stay under the cap", async () => {
  const discounts = createDiscountService(db(), TEST_ORG, () => NOW);
  await discounts.save({ kind: "delivery", label: "Week", percent: 10, active: true }, owner);
  await discounts.saveCap({ maxPercent: 15 }, owner);
  await make({ percent: 10 });
  // 54000: automatic 5400, then 10% of 48600 would be 4860 but only 15% - 10% = 2700 is left.
  const o = await orders().get(await placed("cus_a", "SAVE10"));
  expect(o).toMatchObject({ discountAed: 54, couponDiscountAed: 27, totalAed: 459 });
  // No room at all: refused.
  await discounts.saveCap({ maxPercent: 10 }, owner);
  expect(await place("cus_b", "SAVE10")).toEqual({ ok: false, code: "coupon_not_valid" });
  // Without a cap the coupon is whole: 10% of 48600.
  await discounts.saveCap({ maxPercent: null }, owner);
  expect(await orders().get(await placed("cus_c", "SAVE10"))).toMatchObject({ discountAed: 54, couponDiscountAed: 48.6, totalAed: 437.4 });
});

test("the quote shows the same price the order is written at", async () => {
  await make({ percent: undefined, amountAed: 40 });
  const quote = await orders().quote("msz_full", dayPick(6), ALL_MEALS, { code: "SAVE10", customerId: "cus_a" });
  expect(quote).toMatchObject({ total: 50_000, couponOff: 4_000, subtotal: 54_000, refused: null, coupon: { code: "SAVE10" } });
  expect(await orders().quote("msz_full", dayPick(6), ALL_MEALS, { code: "NOPE", customerId: "cus_a" })).toMatchObject({ total: 54_000, couponOff: 0, refused: { code: "coupon_unknown" } });
  expect(await orders().quote("msz_full", dayPick(6), ALL_MEALS)).toMatchObject({ total: 54_000, refused: null });
  expect((await orders().get(await placed("cus_a", "SAVE10")))?.totalAed).toBe(500);
});

test("with VAT and coins: the coupon first, coins on what is left, earn on the total before VAT", async () => {
  await createCoinService(db(), TEST_ORG, () => NOW).saveSettings({ coinValueFils: 10, coinEarnPct: 2, coinMaxPct: 50, referrerCoins: 0, friendCoins: 0, maxPerReferrer: null }, owner);
  await env.DB.prepare("update app_settings set vat_bps = 500").run();
  await env.DB.prepare("insert into coin_entries (id, created_at, organization_id, customer_id, coins, kind) values ('coi_g', ?, ?, 'cus_a', 100000, 'give')").bind(NOW, TEST_ORG).run();
  await make({ percent: 10 });
  const id = await placed("cus_a", "SAVE10", 0, true);
  // 54000 - 5400 coupon = 48600; coins take at most half: 2430 coins = 24300 fils; the order is 24300.
  const o = await orders().get(id);
  expect(o).toMatchObject({ totalAed: 243, couponDiscountAed: 54, coinsUsed: 2430, coinDiscountAed: 243, vatBps: 500 });
  const pay = await createPaymentService(db(), TEST_ORG, () => NOW).record({ orderId: id, amountAed: 243, method: "cash" }, owner);
  expect(pay.ok).toBe(true);
  const earned = await env.DB.prepare("select coins from coin_entries where order_id = ? and kind = 'earn'").bind(id).first<{ coins: number }>();
  expect(earned!.coins).toBe(coinsEarnedOn(24_300, 200, 10, 500));
  expect(earned!.coins).toBe(46);
});

test("a re-quote with coins on the coupon total tells the screen what the order will earn", async () => {
  await createCoinService(db(), TEST_ORG, () => NOW).saveSettings({ coinValueFils: 10, coinEarnPct: 2, coinMaxPct: 50, referrerCoins: 0, friendCoins: 0, maxPerReferrer: null }, owner);
  await env.DB.prepare("update app_settings set vat_bps = 500").run();
  await make({ percent: 10 });
  const quote = await orders().quote("msz_full", dayPick(6), ALL_MEALS, { code: "SAVE10", customerId: "cus_a" });
  const earn = await createCoinService(db(), TEST_ORG, () => NOW).earnOn(quote!.total, 500);
  expect(earn.coins).toBe(coinsEarnedOn(48_600, 200, 10, 500));
});
