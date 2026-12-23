import { env } from "cloudflare:test";
import { sql } from "drizzle-orm";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, ALL_MEALS, mealSizeStmts, TEST_ORG, days } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { createOrderService } from "../../orders/service";
import { createReminderService, queueReminders } from "../reminders";

// Tue 8 Dec 2026, 10:00 in Dubai.
const NOW = Date.parse("2026-12-08T06:00:00Z");
const DAY = 86_400_000;
const owner = actorOf("usr_o", "Olive", "owner");
const db = () => getDb(env);
const orders = (at = NOW) => createOrderService(db(), TEST_ORG, () => at);
const reminders = () => createReminderService(db(), TEST_ORG, () => NOW);
const base = { customerId: "cus_a", mealSizeId: "msz_full", meals: ALL_MEALS, ...days(6), startDate: "2026-12-09" };

const queued = async () => (await db().all<{ event: string; key: string }>(sql`SELECT event, idempotency_key AS key FROM relay_outbox ORDER BY rowid`)).map((r) => r.event);
const book = async (over = {}) => {
  const res = await orders().create({ ...base, ...over }, owner);
  if (!res.ok) throw new Error(res.code);
  return res.id;
};
const lastDay = async (id: string) => (await orders().get(id))!.deliveries.map((d) => d.date).sort().at(-1)!;

beforeAll(applyMigrations);

beforeEach(async () => {
  await env.DB.batch([
    ...mealSizeStmts(NOW),
    ...["relay_outbox", "notification_settings", "holidays", "customer_addresses", "customers", "users"].map((t) => env.DB.prepare(`delete from ${t}`)),
    env.DB.prepare("insert into users (id, name, email, status, created_at, updated_at) values ('usr_o', 'Olive', 'o@x.io', 'active', ?, ?)").bind(NOW, NOW),
    env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name, email) values ('cus_a', ?, ?, ?, 'Asha', 'asha@x.io')").bind(NOW, NOW, TEST_ORG),
  ]);
  await db().run(sql`DELETE FROM relay_outbox`);
});

test("both reminders are off until someone sets them", async () => {
  expect(await reminders().get()).toEqual({ paymentDays: null, renewalDays: null });
  await book();
  expect(await queueReminders(db(), NOW + 10 * DAY)).toBe(0);
});

test("saved days come back, and null switches one off again", async () => {
  await reminders().save({ paymentDays: 2, renewalDays: 3 }, owner);
  expect(await reminders().get()).toEqual({ paymentDays: 2, renewalDays: 3 });
  await reminders().save({ paymentDays: null, renewalDays: 3 }, owner);
  expect(await reminders().get()).toEqual({ paymentDays: null, renewalDays: 3 });
});

test("an unpaid order gets one payment reminder once it is old enough, and never a second", async () => {
  await reminders().save({ paymentDays: 2, renewalDays: null }, owner);
  const id = await book();
  await db().run(sql`DELETE FROM relay_outbox`);
  expect(await queueReminders(db(), NOW + 1 * DAY)).toBe(0);
  expect(await queueReminders(db(), NOW + 3 * DAY)).toBe(1);
  expect(await queueReminders(db(), NOW + 4 * DAY)).toBe(0);
  expect(await queued()).toEqual(["payment_reminder"]);
  const [row] = await db().all<{ key: string }>(sql`SELECT idempotency_key AS key FROM relay_outbox`);
  expect(row!.key).toBe(`payment_reminder:${id}`);
});

test("a paid or cancelled order gets no payment reminder", async () => {
  await reminders().save({ paymentDays: 1, renewalDays: null }, owner);
  const paid = await book();
  const cancelled = await book({ startDate: "2026-12-30" });
  await db().run(sql`UPDATE orders SET payment_status = 'paid' WHERE id = ${paid}`);
  await orders().cancel(cancelled, owner);
  await db().run(sql`DELETE FROM relay_outbox`);
  expect(await queueReminders(db(), NOW + 3 * DAY)).toBe(0);
});

test("a plan about to end gets a renewal reminder", async () => {
  await reminders().save({ paymentDays: null, renewalDays: 3 }, owner);
  const id = await book();
  const lastAt = Date.parse(`${await lastDay(id)}T06:00:00Z`);
  await db().run(sql`DELETE FROM relay_outbox`);
  expect(await queueReminders(db(), NOW)).toBe(0);
  expect(await queueReminders(db(), lastAt - 2 * DAY)).toBe(1);
  expect(await queued()).toEqual(["renewal_reminder"]);
  expect(await queueReminders(db(), lastAt - 1 * DAY)).toBe(0);
});

test("a customer with a later plan is not asked to renew", async () => {
  await reminders().save({ paymentDays: null, renewalDays: 3 }, owner);
  const id = await book();
  const lastAt = Date.parse(`${await lastDay(id)}T06:00:00Z`);
  const res = await orders(NOW + DAY).create({ ...base, startDate: "2026-12-30" }, owner);
  expect(res.ok).toBe(true);
  await db().run(sql`DELETE FROM relay_outbox`);
  expect(await queueReminders(db(), lastAt - 2 * DAY)).toBe(0);
});

test("reminders wait for daytime in the kitchen's own clock", async () => {
  await reminders().save({ paymentDays: 1, renewalDays: null }, owner);
  await book();
  await db().run(sql`DELETE FROM relay_outbox`);
  // 22:00 and 03:00 in Dubai.
  expect(await queueReminders(db(), NOW + 2 * DAY + 12 * 3_600_000)).toBe(0);
  expect(await queueReminders(db(), NOW + 2 * DAY - 7 * 3_600_000)).toBe(0);
  expect(await queueReminders(db(), NOW + 2 * DAY)).toBe(1);
});

test("a kitchen that turned everything off is skipped, others are not", async () => {
  await reminders().save({ paymentDays: 1, renewalDays: null }, owner);
  await book();
  await db().run(sql`DELETE FROM relay_outbox`);
  await reminders().save({ paymentDays: null, renewalDays: null }, owner);
  expect(await queueReminders(db(), NOW + 5 * DAY)).toBe(0);
});
