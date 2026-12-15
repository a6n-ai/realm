import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, ALL_MEALS, insertOrg, mealSizeStmts, TEST_ORG, days } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { createOrderService } from "../../orders/service";
import { createPaymentService } from "../../payments/service";
import { createSettingsService } from "../../settings/service";
import { createWalletService } from "../../wallet/service";
import { coinsEarnedOn } from "../earn";
import { attachReferral, coinSync, createCoinService } from "../service";

// Tue 8 Dec 2026, 10:00 in Dubai: the earliest start is Wed 9 Dec.
const NOW = Date.parse("2026-12-08T06:00:00Z");
const owner = actorOf("usr_o", "Olive", "owner");
const coins = (org = TEST_ORG) => createCoinService(getDb(env), org, () => NOW);
const orders = (org = TEST_ORG) => createOrderService(getDb(env), org, () => NOW);
const payments = () => createPaymentService(getDb(env), TEST_ORG, () => NOW);
const attach = (friend: string, code: string, org = TEST_ORG) => attachReferral(getDb(env), org, friend, code, () => NOW);

const OFF = { coinValueFils: 10, coinEarnPct: 0, coinMaxPct: 50, referrerCoins: 0, friendCoins: 0, maxPerReferrer: null };
const settings = (over: Partial<Parameters<ReturnType<typeof coins>["saveSettings"]>[0]> = {}) => coins().saveSettings({ ...OFF, ...over }, owner);

beforeAll(applyMigrations);

const customer = (id: string, name: string, phone: string, org = TEST_ORG) =>
  env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name, phone, referral_code) values (?, ?, ?, ?, ?, ?, ?)").bind(id, NOW, NOW, org, name, phone, id.at(-1)!.toUpperCase().repeat(8));
const CODE = { a: "AAAAAAAA", b: "BBBBBBBB", c: "CCCCCCCC" };

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare("delete from coin_entries"),
    env.DB.prepare("delete from referrals"),
    env.DB.prepare("delete from stripe_events"),
    ...mealSizeStmts(NOW),
    env.DB.prepare("delete from customer_addresses"),
    env.DB.prepare("delete from customers"),
    env.DB.prepare("delete from app_settings"),
    env.DB.prepare("delete from discounts"),
    env.DB.prepare("delete from kitchen_settings"),
    env.DB.prepare("delete from users"),
    env.DB.prepare("insert into users (id, name, email, status, created_at, updated_at) values ('usr_o', 'Olive', 'o@x.io', 'active', ?, ?)").bind(NOW, NOW),
    customer("cus_a", "Asha Rao", "0501111111"),
    customer("cus_b", "Bilal Khan", "0502222222"),
    customer("cus_c", "Chen Li", "0503333333"),
  ]);
});

// 6 days of msz_full = AED 540. Each `week` is its own window, so one customer can hold several.
const STARTS = ["2026-12-09", "2026-12-16", "2026-12-23", "2026-12-30"];
const input = (customerId: string, week = 0, useCoins = false) => ({ customerId, mealSizeId: "msz_full", meals: ALL_MEALS, ...days(6), startDate: STARTS[week]!, useCoins });
const create = async (customerId = "cus_a", week = 0, useCoins = false) => {
  const res = await orders().create(input(customerId, week, useCoins), owner);
  if (!res.ok) throw new Error(res.code);
  return res.id;
};
const pay = async (orderId: string, amountAed = 540) => {
  const res = await payments().record({ orderId, amountAed, method: "cash" }, owner);
  if (!res.ok) throw new Error(res.code);
  return res.id;
};
const refund = (id: string, amountAed = 540) => payments().refund({ id, amountAed }, owner);
const give = (customerId: string, n: number) => coins().give({ customerId, coins: n, direction: "give", note: "Goodwill" }, owner);
const bal = (id: string) => coins().balance(id);
const rows = async <T = Record<string, unknown>>(q: string) => (await env.DB.prepare(q).all<T>()).results;
const referral = async (friend = "cus_a") => (await rows(`select status, referrer_coins, friend_coins, order_id from referrals where friend_customer_id = '${friend}'`))[0];

test("a code does nothing while referral rewards are off", async () => {
  await settings({ coinEarnPct: 2.5 });
  expect(await attach("cus_a", CODE.b)).toBe(false);
  await settings({ friendCoins: 100 });
  expect(await rows("select * from referrals")).toEqual([]);
});

test("the defaults award nothing", async () => {
  await pay(await create());
  expect(await rows("select * from coin_entries")).toEqual([]);
});

test("an order earns once it is fully paid, and syncing again writes nothing more", async () => {
  await settings({ coinEarnPct: 2.5 });
  const id = await create();
  const first = await pay(id, 200);
  expect(await bal("cus_a")).toBe(0);
  await pay(id, 340);
  // 2.5% of 54000 fils at 10 fils a coin.
  expect(await bal("cus_a")).toBe(135);
  const db = getDb(env);
  for (const q of coinSync(TEST_ORG, id, NOW)) await db.run(q);
  for (const q of coinSync(TEST_ORG, id, NOW)) await db.run(q);
  expect((await rows("select kind, coins from coin_entries"))).toEqual([{ kind: "earn", coins: 135 }]);
  // A partial refund changes nothing.
  await refund(first, 100);
  expect(await bal("cus_a")).toBe(135);
  expect(await rows("select * from coin_entries")).toHaveLength(1);
});

test("a referral pays both once, on the friend's first paid order only", async () => {
  await settings({ referrerCoins: 100, friendCoins: 50 });
  await attach("cus_a", CODE.b);
  const first = await create("cus_a", 0);
  await pay(first);
  await pay(await create("cus_a", 1));
  expect([await bal("cus_a"), await bal("cus_b")]).toEqual([50, 100]);
  expect(await referral()).toMatchObject({ status: "rewarded", referrer_coins: 100, friend_coins: 50, order_id: first });
});

test("a referrer at the limit earns no more, the friend still does", async () => {
  await settings({ referrerCoins: 100, friendCoins: 50, maxPerReferrer: 1 });
  await attach("cus_a", CODE.b);
  await attach("cus_c", CODE.b);
  await pay(await create("cus_a"));
  await pay(await create("cus_c"));
  expect([await bal("cus_b"), await bal("cus_c")]).toEqual([100, 50]);
  expect(await referral("cus_c")).toMatchObject({ status: "rewarded", referrer_coins: 0, friend_coins: 50 });
});

test("self, circular, second and late referrals are refused", async () => {
  await settings({ friendCoins: 50 });
  expect(await attach("cus_a", CODE.a)).toBe(false);
  expect(await attach("cus_a", "NOSUCH")).toBe(false);
  expect(await attach("cus_a", CODE.b.toLowerCase())).toBe(true);
  expect(await attach("cus_b", CODE.a)).toBe(false);
  expect(await attach("cus_a", CODE.c)).toBe(false);
  const paidFor = await create("cus_c");
  // Even a part payment makes them an existing customer, cancelled order or not.
  await pay(paidFor, 100);
  await orders().cancel(paidFor, owner);
  expect(await attach("cus_c", CODE.b)).toBe(false);
});

test("cancelling reverses what the order gave, and the referral never pays again", async () => {
  await settings({ coinEarnPct: 2.5, referrerCoins: 100, friendCoins: 50 });
  await attach("cus_a", CODE.b);
  const id = await create();
  await pay(id);
  await orders().cancel(id, owner);
  expect([await bal("cus_a"), await bal("cus_b")]).toEqual([0, 0]);
  expect(await referral()).toMatchObject({ status: "reversed" });
  await pay(await create("cus_a", 1));
  expect([await bal("cus_a"), await bal("cus_b")]).toEqual([135, 0]);
});

test("a full refund reverses, and spent coins can leave a balance below zero", async () => {
  await settings({ coinEarnPct: 2.5 });
  const id = await create();
  const payment = await pay(id);
  await coins().give({ customerId: "cus_a", coins: 100, direction: "take", note: "Used elsewhere" }, owner);
  await refund(payment);
  expect(await bal("cus_a")).toBe(-100);
  expect((await rows("select kind from coin_entries order by kind")).map((r) => r.kind)).toEqual(["earn", "earn_back", "take"]);
  // Staff can still give while the balance is below zero.
  expect((await give("cus_a", 10)).ok).toBe(true);
  expect(await bal("cus_a")).toBe(-90);
});

test("spent coins stay spent through a refund, and return only when the order is cancelled", async () => {
  await give("cus_a", 1000);
  const id = await create("cus_a", 0, true);
  const payment = await pay(id, 440);
  await refund(payment, 440);
  // The order still carries its coin discount, so the coins still paid for it.
  expect(await bal("cus_a")).toBe(0);
  await orders().cancel(id, owner);
  expect(await bal("cus_a")).toBe(1000);
});

test("cancelling after a day was delivered keeps the spent coins", async () => {
  await give("cus_a", 1000);
  const id = await create("cus_a", 0, true);
  await env.DB.prepare("update deliveries set cutoff_at = 0 where id = (select id from deliveries where order_id = ? order by date limit 1)").bind(id).run();
  await orders().cancel(id, owner);
  expect(await bal("cus_a")).toBe(0);
  // Staff can still take the money for what was delivered.
  expect((await payments().record({ orderId: id, amountAed: 40, method: "cash" }, owner)).ok).toBe(true);
});

test("a cancelled order whose coins came back takes no more money", async () => {
  await give("cus_a", 1000);
  const id = await create("cus_a", 0, true);
  await orders().cancel(id, owner);
  expect(await bal("cus_a")).toBe(1000);
  expect(await payments().record({ orderId: id, amountAed: 440, method: "cash" }, owner)).toEqual({ ok: false, code: "order_cancelled" });
});

test("a customer with a running order cannot be referred, one whose order was cancelled can", async () => {
  await settings({ friendCoins: 50 });
  const id = await create("cus_b", 0);
  const code = (await coins().mine("cus_a"))!.code;
  expect(await attach("cus_b", code)).toBe(false);
  await orders().cancel(id, owner);
  expect(await attach("cus_b", code)).toBe(true);
});

test("using coins lowers the total and the balance", async () => {
  await give("cus_a", 1000);
  expect(await coins().forSubtotal("cus_a", 540)).toEqual({ balance: 1000, usable: 1000, discountAed: 100, earnCoins: 0, earnAed: 0 });
  const o = await orders().get(await create("cus_a", 0, true));
  expect(o).toMatchObject({ totalAed: 440, coinsUsed: 1000, coinDiscountAed: 100 });
  expect(await bal("cus_a")).toBe(0);
});

test("coins never pay more than the maximum percent, and are not used unless asked", async () => {
  await give("cus_a", 100_000);
  expect((await orders().get(await create("cus_a", 1)))?.totalAed).toBe(540);
  // Half of AED 540 at AED 0.10 a coin.
  expect(await coins().forSubtotal("cus_a", 540)).toEqual({ balance: 100_000, usable: 2700, discountAed: 270, earnCoins: 0, earnAed: 0 });
  expect(await orders().get(await create("cus_a", 0, true))).toMatchObject({ totalAed: 270, coinsUsed: 2700 });
  expect(await bal("cus_a")).toBe(97_300);
});

test("two orders at once cannot spend the same coins", async () => {
  await give("cus_a", 1000);
  const made = await Promise.all([orders().create(input("cus_a", 0, true), owner), orders().create(input("cus_a", 1, true), owner)]);
  expect(await bal("cus_a")).toBe(0);
  expect(await rows("select sum(coins_used) as n from orders")).toEqual([{ n: 1000 }]);
  expect(made.filter((r) => !r.ok)).toEqual([{ ok: false, code: "coins_changed" }]);
  // The refused one wrote no order and no delivery days.
  expect(await rows("select count(*) as n from deliveries")).toEqual([{ n: 6 }]);
});

test("a waiting order spends once, even tapped twice", async () => {
  await give("cus_a", 1000);
  const tap = () => orders().create(input("cus_a", 0, true), owner, { waiting: true });
  const made = await Promise.all([tap(), tap()]);
  expect(made.map((r) => (r.ok ? "ok" : r.code)).sort()).toEqual(["already_waiting", "ok"]);
  expect(await bal("cus_a")).toBe(0);
  expect(await rows("select coins from coin_entries where kind = 'spend'")).toEqual([{ coins: -1000 }]);
});

test("spent coins return when an unpaid order is cancelled", async () => {
  await give("cus_a", 1000);
  const id = await create("cus_a", 0, true);
  await orders().cancel(id, owner);
  expect(await bal("cus_a")).toBe(1000);
});

test("a cancelled order that holds money keeps the coins until it is refunded", async () => {
  await give("cus_a", 1000);
  const id = await create("cus_a", 0, true);
  const payment = await pay(id, 440);
  await orders().cancel(id, owner);
  expect(await bal("cus_a")).toBe(0);
  await refund(payment, 40);
  expect(await bal("cus_a")).toBe(0);
  await refund(payment, 400);
  expect(await bal("cus_a")).toBe(1000);
});

test("paying from the wallet and through Stripe award too, and a Stripe refund reverses", async () => {
  await settings({ coinEarnPct: 2.5 });
  const wallet = createWalletService(getDb(env), TEST_ORG, () => NOW);
  await wallet.adjust({ customerId: "cus_a", direction: "credit", amountAed: 540, note: "Credit" }, owner);
  await wallet.pay(await create("cus_a", 0), 540, owner);
  expect(await bal("cus_a")).toBe(135);

  const id = await create("cus_a", 1);
  const link = await payments().stripeLink(id, owner, async () => ({ sessionId: "cs_1", url: "https://x.test", expiresAt: NOW + 3_600_000 }));
  if (!link.ok) throw new Error(link.code);
  await payments().applyStripe({ kind: "paid", eventId: "evt_1", piId: "pi_1", paymentRef: link.id, amountCents: 54000, currency: "aed" });
  expect(await bal("cus_a")).toBe(270);
  await payments().applyStripe({ kind: "refunded", eventId: "evt_2", piId: "pi_1", amountRefundedCents: 54000, fullyRefunded: true });
  expect(await bal("cus_a")).toBe(135);
});

test("a take cannot go below zero", async () => {
  await give("cus_a", 10);
  expect(await coins().give({ customerId: "cus_a", coins: 11, direction: "take", note: "x" }, owner)).toEqual({ ok: false, code: "insufficient" });
  expect(await bal("cus_a")).toBe(10);
});

test("one kitchen cannot read, move or refer another's coins", async () => {
  const other = await insertOrg();
  await customer("cus_x", "Xia", "0509999999", other).run();
  await give("cus_a", 100);
  expect(await coins(other).balance("cus_a")).toBe(0);
  expect(await coins(other).give({ customerId: "cus_a", coins: 1, direction: "take", note: "x" }, owner)).toEqual({ ok: false, code: "not_found" });
  expect((await coins(other).ledger({ page: 1 }, ["customer:read"])).rows).toEqual([]);
  expect((await coins(other).balances({ page: 1 }, ["customer:read"])).rows).toEqual([]);
  expect(await coins(other).forSubtotal("cus_a", 540)).toEqual({ balance: 0, usable: 0, discountAed: 0, earnCoins: 0, earnAed: 0 });
  expect(await coins(other).mine("cus_a")).toBeNull();
  await settings({ friendCoins: 50 });
  await coins(other).saveSettings({ ...OFF, friendCoins: 50 }, owner);
  expect(await attach("cus_x", CODE.a, other)).toBe(false);
  expect(await attach("cus_a", "XXXXXXXX")).toBe(false);
  expect(await attach("cus_a", CODE.b, other)).toBe(false);
});

test("settings keep the percent as typed and leave the business hours alone", async () => {
  await createSettingsService(getDb(env), TEST_ORG, () => NOW).saveGeneral({ timeZone: "Asia/Kolkata", deliveryDays: [1, 2], cutoffHour: 20 }, owner);
  const saved = { coinValueFils: 25, coinEarnPct: 2.57, coinMaxPct: 30, referrerCoins: 5, friendCoins: 6, maxPerReferrer: 3 };
  await settings(saved);
  expect(await coins().settings()).toEqual(saved);
  expect(await rows("select time_zone, cutoff_hour, coin_earn_bps from app_settings")).toEqual([{ time_zone: "Asia/Kolkata", cutoff_hour: 20, coin_earn_bps: 257 }]);
});

test("the customer's page makes one code; the public offer shows a first name only, and nothing when off", async () => {
  await env.DB.prepare("update customers set referral_code = null where id = 'cus_a'").run();
  const first = await coins().mine("cus_a");
  expect(first?.code).toMatch(/^[2-9A-Z]{8}$/);
  expect((await coins().mine("cus_a"))?.code).toBe(first?.code);
  expect(await coins().offer(first!.code)).toBeNull();
  await settings({ friendCoins: 50 });
  expect(await coins().offer(first!.code)).toEqual({ referrerCoins: 0, friendCoins: 50, coinValueFils: 10, coinMaxPct: 50, maxPerReferrer: null, firstName: "Asha" });
  expect(await coins().offer("WRONG")).toEqual({ referrerCoins: 0, friendCoins: 50, coinValueFils: 10, coinMaxPct: 50, maxPerReferrer: null });
  // An account that signed up by code is named after its email.
  await env.DB.prepare("update customers set name = 'asha@x.test' where id = 'cus_a'").run();
  expect(await coins().offer(first!.code)).not.toHaveProperty("firstName");
});

test("the staff lists name who holds and who referred", async () => {
  await settings({ friendCoins: 50 });
  await attach("cus_a", CODE.b);
  await give("cus_a", 30);
  await give("cus_b", 70);
  expect((await coins().balances({ page: 1 }, ["customer:read"])).rows.map((r) => [r.customerName, r.balance])).toEqual([["Bilal Khan", 70], ["Asha Rao", 30]]);
  expect((await coins().ledger({ page: 1, customerId: "cus_a" }, ["customer:read"])).rows).toEqual([expect.objectContaining({ coins: 30, kind: "give", note: "Goodwill", actorName: "Olive" })]);
  expect((await coins().referrals({ page: 1 })).rows).toEqual([expect.objectContaining({ referrerName: "Bilal Khan", friendName: "Asha Rao", status: "joined" })]);
});

test("balances show phone numbers only with customer:read", async () => {
  await give("cus_a", 10);
  expect((await coins().balances({ page: 1 }, ["wallet:read"])).rows.map((r) => r.phone)).toEqual([null]);
});

test("a phone search finds nothing without customer:read", async () => {
  await env.DB.prepare("update customers set phone = '0509998877' where id = 'cus_a'").run();
  await give("cus_a", 10);
  const q = { page: 1, q: "0509998877" };
  expect((await coins().balances(q, ["wallet:read"])).rows).toEqual([]);
  expect((await coins().ledger(q, ["wallet:read"])).rows).toEqual([]);
  expect((await coins().balances(q, ["customer:read"])).rows).toHaveLength(1);
  expect((await coins().ledger(q, ["customer:read"])).rows).toHaveLength(1);
});

test("the earn helper rounds down and says 0 for off, tiny or negative totals", () => {
  expect(coinsEarnedOn(32000, 200, 10)).toBe(64);
  expect(coinsEarnedOn(54000, 250, 10)).toBe(135);
  // 2% of AED 4.99 is 9.98 fils: not one 10 fil coin.
  expect(coinsEarnedOn(499, 200, 10)).toBe(0);
  expect(coinsEarnedOn(32000, 0, 10)).toBe(0);
  expect(coinsEarnedOn(0, 200, 10)).toBe(0);
  expect(coinsEarnedOn(-500, 200, 10)).toBe(0);
  expect(coinsEarnedOn(32000, 200, 0)).toBe(0);
});

test("the helper earns on the total before VAT", () => {
  // 54000 holds 2571 of 5% VAT, leaving 51429: 2% at 10 fils a coin is 102.
  expect(coinsEarnedOn(54000, 200, 10, 500)).toBe(102);
  expect(coinsEarnedOn(54000, 200, 10, 0)).toBe(108);
  expect(coinsEarnedOn(54000, 200, 10)).toBe(108);
  // 525 holds 25 of VAT, leaving 500: 2% is 10 fils, one coin.
  expect(coinsEarnedOn(525, 200, 10, 500)).toBe(1);
  expect(coinsEarnedOn(524, 200, 10, 500)).toBe(0);
});

test("the helper and coinSync's SQL give the same coins for several totals", async () => {
  const db = getDb(env);
  await settings({ coinEarnPct: 2, coinValueFils: 10 });
  const id = await create("cus_a", 0);
  for (const [total, bps, value] of [[54000, 200, 10], [53999, 200, 10], [499, 200, 10], [599, 200, 10], [32000, 200, 10], [1, 200, 10], [99999, 333, 7], [100000, 10000, 100], [4999, 150, 25], [0, 200, 10]] as const) {
    await env.DB.batch([
      env.DB.prepare("delete from coin_entries"),
      env.DB.prepare("update orders set total = ?, payment_status = 'paid' where id = ?").bind(total, id),
      env.DB.prepare("update app_settings set coin_earn_bps = ?, coin_value_fils = ?").bind(bps, value),
    ]);
    for (const q of coinSync(TEST_ORG, id, NOW)) await db.run(q);
    const [row] = await rows<{ coins: number }>("select coalesce(sum(coins), 0) as coins from coin_entries where kind = 'earn'");
    expect(row!.coins, `${total} fils at ${bps} bps, ${value} fils a coin`).toBe(coinsEarnedOn(total, bps, value));
  }
});

test("the helper and coinSync's SQL agree before VAT over many totals and rates", async () => {
  const db = getDb(env);
  await settings({ coinEarnPct: 2, coinValueFils: 10 });
  const id = await create("cus_a", 0);
  const totals = [1, 2, 20, 21, 100, 499, 524, 525, 526, 1050, 4999, 5250, 9999, 10000, 33333, 53999, 54000, 54001, 99999, 123457, 500000];
  for (const vat of [0, 500, 1, 333, 1500, 2000]) {
    for (const [bps, value] of [[200, 10], [250, 10], [333, 7], [10000, 100]] as const) {
      for (const total of totals) {
        await env.DB.batch([
          env.DB.prepare("delete from coin_entries"),
          env.DB.prepare("update orders set total = ?, vat_bps = ?, payment_status = 'paid' where id = ?").bind(total, vat, id),
          env.DB.prepare("update app_settings set coin_earn_bps = ?, coin_value_fils = ?").bind(bps, value),
        ]);
        for (const q of coinSync(TEST_ORG, id, NOW)) await db.run(q);
        const [row] = await rows<{ coins: number }>("select coalesce(sum(coins), 0) as coins from coin_entries where kind = 'earn'");
        expect(row!.coins, `${total} fils, ${vat} vat bps, ${bps} earn bps, ${value} fils a coin`).toBe(coinsEarnedOn(total, bps, value, vat));
      }
    }
  }
});

test("a paid order earns on the amount before VAT, using the VAT rate it was sold at", async () => {
  await settings({ coinEarnPct: 2 });
  await env.DB.prepare("update app_settings set vat_bps = 500").run();
  const id = await create();
  expect(await coins().pending("cus_a")).toEqual([expect.objectContaining({ orderId: id, coins: 102 })]);
  expect(await coins().forSubtotal("cus_b", 540)).toMatchObject({ earnCoins: 102 });
  expect((await orders().get(id))?.earnCoins).toBe(102);
  // A later rate change does not touch an order already sold.
  await env.DB.prepare("update app_settings set vat_bps = 0").run();
  await pay(id);
  expect(await rows("select kind, coins from coin_entries")).toEqual([{ kind: "earn", coins: 102 }]);
});

test("pending coins list a customer's own unpaid orders only, never cancelled or paid ones", async () => {
  await settings({ coinEarnPct: 2 });
  const unpaid = await create("cus_a", 0);
  const paid = await create("cus_a", 1);
  await pay(paid);
  const gone = await create("cus_a", 2);
  await orders().cancel(gone, owner);
  await create("cus_b", 0);
  // 2% of AED 540 at 10 fils a coin.
  expect(await coins().pending("cus_a")).toEqual([{ orderId: unpaid, planName: expect.any(String), startDate: STARTS[0], coins: 108 }]);
  expect((await coins().mine("cus_a"))?.pending).toHaveLength(1);
  expect(await bal("cus_a")).toBe(108);
  await pay(unpaid);
  expect(await coins().pending("cus_a")).toEqual([]);
  expect(await bal("cus_a")).toBe(216);
});

test("pending coins are empty while earning is off, for a tiny order, and for another kitchen", async () => {
  await create("cus_a", 0);
  expect(await coins().pending("cus_a")).toEqual([]);
  await settings({ coinEarnPct: 0.01 });
  expect(await coins().pending("cus_a")).toEqual([]);
  await settings({ coinEarnPct: 2 });
  const other = await insertOrg();
  expect(await coins(other).pending("cus_a")).toEqual([]);
  expect(await coins().pending("cus_a")).toHaveLength(1);
});

test("earnOn reads today's settings, and forSubtotal earns on the total after the coins it spends", async () => {
  expect(await coins().earnOn(54000, 0)).toEqual({ coins: 0, aed: 0 });
  await settings({ coinEarnPct: 2 });
  expect(await coins().earnOn(54000, 0)).toEqual({ coins: 108, aed: 10.8 });
  expect(await coins().earnOn(499, 0)).toEqual({ coins: 0, aed: 0 });
  // 54000 with 5% VAT inside is 51429 before it: 102 coins.
  expect(await coins().earnOn(54000, 500)).toEqual({ coins: 102, aed: 10.2 });
  await give("cus_a", 1000);
  // AED 100 of coins off AED 540 leaves 44000 fils: 88 coins.
  expect(await coins().forSubtotal("cus_a", 540)).toMatchObject({ discountAed: 100, earnCoins: 88, earnAed: 8.8 });
  expect(await coins().forSubtotal("cus_b", 540)).toMatchObject({ discountAed: 0, earnCoins: 108 });
});

test("the staff order detail says what an unpaid order earns, and nothing once paid, cancelled or with earning off", async () => {
  const detail = async (id: string) => (await orders().get(id))!.earnCoins;
  const id = await create("cus_a", 0);
  expect(await detail(id)).toBe(0);
  await settings({ coinEarnPct: 2 });
  expect(await detail(id)).toBe(108);
  await pay(id, 200);
  expect(await detail(id)).toBe(108);
  await pay(id, 340);
  expect(await detail(id)).toBe(0);
  const gone = await create("cus_a", 1);
  await orders().cancel(gone, owner);
  expect(await detail(gone)).toBe(0);
});
