import { env } from "cloudflare:test";
import { atomic } from "@foundry/database";
import { sql } from "drizzle-orm";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, ALL_MEALS, mealSizeStmts, TEST_ORG, days as bought } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { createOrderService } from "../../orders/service";
import { listEmails } from "../log";
import { createPaymentService } from "../../payments/service";
import { createSettingsService } from "../../settings/service";
import { createWalletService } from "../../wallet/service";

// Tue 8 Dec 2026, 10:00 in Dubai.
const NOW = Date.parse("2026-12-08T06:00:00Z");
const owner = actorOf("usr_o", "Olive", "owner");
const db = () => getDb(env);
const orders = () => createOrderService(db(), TEST_ORG, () => NOW);
const payments = () => createPaymentService(db(), TEST_ORG, () => NOW);
const wallet = () => createWalletService(db(), TEST_ORG, () => NOW);
const settings = () => createSettingsService(db(), TEST_ORG, () => NOW);
const base = { customerId: "cus_a", mealSizeId: "msz_full", meals: ALL_MEALS, ...bought(6), startDate: "2026-12-09" };

const queued = async () =>
  (await db().all<{ event: string; payload: string }>(sql`SELECT event, payload FROM relay_outbox ORDER BY rowid`)).map((r) => ({
    event: r.event,
    ...(JSON.parse(r.payload) as Record<string, unknown>),
  }));
const events = async () => (await queued()).map((m) => m.event);
const create = async (over = {}) => {
  const res = await orders().create({ ...base, ...over }, owner);
  if (!res.ok) throw new Error(res.code);
  return res.id;
};
const days = async (id: string) => (await orders().get(id))!.deliveries.map((d) => [d.date, d.status]);
const close = (date: string) => settings().addHoliday({ date, name: "Closed" }, owner, (id) => orders().closeDay(date, id, owner));

beforeAll(applyMigrations);

beforeEach(async () => {
  await env.DB.batch([
    ...mealSizeStmts(NOW),
    ...["relay_outbox", "holidays", "customer_addresses", "customers", "users"].map((t) => env.DB.prepare(`delete from ${t}`)),
    env.DB.prepare("insert into users (id, name, email, status, created_at, updated_at) values ('usr_o', 'Olive', 'o@x.io', 'active', ?, ?)").bind(NOW, NOW),
    env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name, email) values ('cus_a', ?, ?, ?, 'Asha', 'asha@x.io')").bind(NOW, NOW, TEST_ORG),
  ]);
});

test("creating and cancelling an order each queue one email", async () => {
  const id = await create();
  await orders().cancel(id, owner);
  expect(await queued()).toMatchObject([
    { event: "order_created", days: 6, startDate: "2026-12-09", total: 54000 },
    { event: "order_cancelled" },
  ]);
});

test("money in, money back and wallet credit queue emails; a refused debit queues none", async () => {
  const id = await create();
  const paid = await payments().record({ orderId: id, method: "cash", amountAed: 100 }, owner);
  if (!paid.ok) throw new Error(paid.code);
  await payments().refund({ id: paid.id, amountAed: 40 }, owner);
  await wallet().adjust({ customerId: "cus_a", direction: "credit", amountAed: 25, note: "sorry" }, owner);
  await wallet().adjust({ customerId: "cus_a", direction: "debit", amountAed: 500, note: "too much" }, owner);
  expect((await queued()).slice(1)).toMatchObject([
    { event: "payment_received", amount: 10000 },
    { event: "refund_issued", amount: 4000, toWallet: false },
    { event: "wallet_credited", amount: 2500 },
  ]);
});

test("a Stripe payment and its refund are told once, however often Stripe repeats", async () => {
  const id = await create();
  const link = await payments().stripeLink(id, owner, async () => ({ sessionId: "cs_1", url: "https://s.test/c", expiresAt: NOW + 3_600_000 }));
  if (!link.ok) throw new Error(link.code);
  const paid = { kind: "paid" as const, eventId: "evt_n1", piId: "pi_n1", paymentRef: link.id, amountCents: 54000, currency: "aed" };
  await payments().applyStripe(paid);
  await payments().applyStripe({ ...paid, eventId: "evt_n1b" });
  await payments().refund({ id: link.id, amountAed: 90 }, owner, async () => {});
  await payments().applyStripe({ kind: "refunded", eventId: "evt_n2", piId: "pi_n1", amountRefundedCents: 9000, fullyRefunded: false });
  // A second refund made in the Stripe dashboard arrives only as an event.
  await payments().applyStripe({ kind: "refunded", eventId: "evt_n3", piId: "pi_n1", amountRefundedCents: 12000, fullyRefunded: false });
  expect((await queued()).slice(1)).toMatchObject([
    { event: "payment_received", amount: 54000 },
    { event: "refund_issued", amount: 9000 },
    { event: "refund_issued", amount: 3000 },
  ]);
});

test("closing a day moves its deliveries to the end of the order and says where they went", async () => {
  const id = await create();
  expect((await close("2026-12-10")).ok).toBe(true);
  expect(await days(id)).toEqual([
    ["2026-12-09", "scheduled"], ["2026-12-10", "paused"], ["2026-12-11", "scheduled"], ["2026-12-12", "scheduled"],
    ["2026-12-14", "scheduled"], ["2026-12-15", "scheduled"], ["2026-12-16", "scheduled"],
  ]);
  expect((await queued()).at(-1)).toMatchObject({ event: "holiday_declared", dates: ["2026-12-10"], movedTo: ["2026-12-16"] });
  // The kitchen is closed: staff cannot switch the day back on.
  expect(await orders().resumeDay(id, "2026-12-10", owner)).toMatchObject({ ok: false });
});

test("removing the holiday puts the day back and says so", async () => {
  const id = await create();
  const h = await close("2026-12-10");
  if (!h.ok) throw new Error(h.code);
  await settings().removeHoliday(h.id, () => orders().reopenDay(h.id, owner));
  expect((await days(id)).map((d) => d[1])).toEqual(Array(6).fill("scheduled"));
  expect((await events()).at(-1)).toBe("holiday_removed");
  // Closing it again works and tells the customer again.
  await close("2026-12-10");
  expect((await events()).at(-1)).toBe("holiday_declared");
});

test("resuming a pause takes back every make-up day that came from it", async () => {
  const id = await create();
  await orders().pauseDay(id, "2026-12-10", owner);
  await orders().pauseDay(id, "2026-12-16", owner);
  await orders().resumeDay(id, "2026-12-10", owner);
  expect(await days(id)).toHaveLength(6);
});

test("the log shows this kitchen's emails only", async () => {
  await create();
  expect((await listEmails(db(), TEST_ORG, { page: 1 })).rows).toMatchObject([{ orderCustomer: "Asha", email: "asha@x.io", event: "order_created", status: "pending" }]);
  expect((await listEmails(db(), "org_other", { page: 1 })).rows).toEqual([]);
});

// Staff pause or change a day between the holiday reading it and writing it.
test("a day paused while the holiday is being added gets one make-up and no holiday email", async () => {
  const id = await create();
  const moves = await orders().closeDay("2026-12-10", "hol_race", owner);
  await orders().pauseDay(id, "2026-12-10", owner);
  await atomic(db(), () => moves);
  expect(await days(id)).toHaveLength(7);
  expect(await events()).toEqual(["order_created"]);
});

test("a make-up paused while the holiday is being removed is left alone", async () => {
  const id = await create();
  const h = await close("2026-12-10");
  if (!h.ok) throw new Error(h.code);
  const moves = await orders().reopenDay(h.id, owner);
  await orders().pauseDay(id, "2026-12-16", owner);
  await atomic(db(), () => moves);
  expect((await days(id)).filter(([d]) => d === "2026-12-10" || d === "2026-12-16")).toEqual([["2026-12-10", "paused"], ["2026-12-16", "paused"]]);
  expect(await events()).not.toContain("holiday_removed");
});

test("two closed days added at once both move their deliveries", async () => {
  const id = await create();
  expect((await Promise.all([close("2026-12-10"), close("2026-12-11")])).map((r) => r.ok)).toEqual([true, true]);
  const booked = (await days(id)).filter(([, status]) => status === "scheduled").map(([d]) => d);
  expect(new Set(booked).size).toBe(6);
});

test("the same closed day added twice at once is a duplicate, not a crash", async () => {
  await create();
  const results = await Promise.all([close("2026-12-10"), close("2026-12-10")]);
  expect(results.filter((r) => r.ok)).toHaveLength(1);
  expect(results.find((r) => !r.ok)).toEqual({ ok: false, code: "duplicate" });
});

test("a make-up day skips the days of the customer's next plan", async () => {
  const first = await create();
  const last = (await days(first)).at(-1)![0]!;
  const next = await create({ startDate: "2026-12-17" });
  const theirs = (await days(next)).map(([d]) => d);
  await close("2026-12-10");
  const makeup = (await days(first)).at(-1)![0]!;
  expect(makeup > last).toBe(true);
  expect(theirs).not.toContain(makeup);
});

test("the log's filters narrow rows and pages, and a page past the end shows the last", async () => {
  const seed = (org: string, count: number) =>
    env.DB.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${count})
      INSERT INTO relay_outbox (id, created_at, organization_id, event, idempotency_key, recipient_id, recipient_email, next_attempt_at)
      SELECT '${org}_' || i, i, '${org}', 'order_created', '${org}_' || i, 'cus_a', 'm' || i || '@x.io', i FROM n`);
  await env.DB.batch([
    env.DB.prepare("insert or ignore into organizations (id, name, slug, created_at) values ('org_c2', 'C2', 'c2', ?)").bind(NOW),
    env.DB.prepare("delete from relay_outbox"),
    seed(TEST_ORG, 26),
    seed("org_c2", 30),
    env.DB.prepare("update relay_outbox set status = 'failed' where id = ?").bind(`${TEST_ORG}_3`),
    env.DB.prepare("update relay_outbox set event = 'refund_issued' where id = ?").bind(`${TEST_ORG}_4`),
  ]);
  expect(await listEmails(db(), TEST_ORG, { page: 9 })).toMatchObject({ page: 2, pages: 2, rows: [{ email: "m1@x.io" }] });
  expect(await listEmails(db(), TEST_ORG, { status: "failed", page: 9 })).toMatchObject({ page: 1, pages: 1, rows: [{ email: "m3@x.io" }] });
  expect(await listEmails(db(), TEST_ORG, { event: "refund_issued", page: 1 })).toMatchObject({ pages: 1, rows: [{ email: "m4@x.io" }] });
});
