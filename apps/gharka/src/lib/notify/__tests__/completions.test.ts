import { env } from "cloudflare:test";
import { sql } from "drizzle-orm";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, ALL_MEALS, days, mealSizeStmts, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { createOrderService } from "../../orders/service";
import { queueCompletions } from "../completions";

// Tue 8 Dec 2026, 10:00 in Dubai.
const NOW = Date.parse("2026-12-08T06:00:00Z");
const DAY = 86_400_000;
const HOUR = 3_600_000;
const owner = actorOf("usr_o", "Olive", "owner");
const db = () => getDb(env);
const orders = (at = NOW) => createOrderService(db(), TEST_ORG, () => at);
const base = { customerId: "cus_a", mealSizeId: "msz_full", meals: ALL_MEALS, ...days(6), startDate: "2026-12-09" };
const outbox = async () => db().all<{ event: string; key: string; payload: string }>(sql`SELECT event, idempotency_key AS key, payload FROM relay_outbox ORDER BY rowid`);
const book = async (over = {}) => {
  const res = await orders().create({ ...base, ...over }, owner);
  if (!res.ok) throw new Error(res.code);
  return res.id;
};
const lastAtOf = async (id: string) => Date.parse(`${(await orders().get(id))!.deliveries.map((d) => d.date).sort().at(-1)!}T06:00:00Z`);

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

test("an order that finished yesterday is queued once", async () => {
  const id = await book();
  const lastAt = await lastAtOf(id);
  await db().run(sql`DELETE FROM relay_outbox`);
  expect(await queueCompletions(db(), lastAt + DAY)).toBe(1);
  const [row] = await outbox();
  expect(row).toMatchObject({ event: "order_completed", key: `order_completed:${id}` });
  expect(JSON.parse(row!.payload)).toMatchObject({ endDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
  expect(await queueCompletions(db(), lastAt + DAY)).toBe(0);
  expect(await queueCompletions(db(), lastAt + 2 * DAY)).toBe(0);
});

test("a plan on its last day is not finished yet", async () => {
  const lastAt = await lastAtOf(await book());
  await db().run(sql`DELETE FROM relay_outbox`);
  expect(await queueCompletions(db(), lastAt)).toBe(0);
});

test("an old finished order is never mailed, so the first run after deploy stays quiet", async () => {
  const lastAt = await lastAtOf(await book());
  await db().run(sql`DELETE FROM relay_outbox`);
  expect(await queueCompletions(db(), lastAt + 10 * DAY)).toBe(0);
});

test("a customer with a later plan is not told it is over", async () => {
  const id = await book();
  const lastAt = await lastAtOf(id);
  expect((await orders(NOW + DAY).create({ ...base, startDate: "2026-12-30" }, owner)).ok).toBe(true);
  await db().run(sql`DELETE FROM relay_outbox`);
  expect(await queueCompletions(db(), lastAt + DAY)).toBe(0);
});

test("nothing goes out at night in the kitchen's clock", async () => {
  const lastAt = await lastAtOf(await book());
  await db().run(sql`DELETE FROM relay_outbox`);
  // 22:00 and 03:00 in Dubai.
  expect(await queueCompletions(db(), lastAt + DAY + 12 * HOUR)).toBe(0);
  expect(await queueCompletions(db(), lastAt + DAY - 7 * HOUR)).toBe(0);
});

test("a customer with no email gets nothing", async () => {
  const lastAt = await lastAtOf(await book());
  await db().run(sql`UPDATE customers SET email = '' WHERE id = 'cus_a'`);
  await db().run(sql`DELETE FROM relay_outbox`);
  expect(await queueCompletions(db(), lastAt + DAY)).toBe(0);
});

test("a customer whose renewal is still waiting for payment is not told it is over", async () => {
  const id = await book();
  const lastAt = await lastAtOf(id);
  const later = await orders(NOW + DAY).create({ ...base, startDate: "2026-12-30" }, owner);
  if (!later.ok) throw new Error(later.code);
  await db().run(sql`UPDATE orders SET status = 'pending' WHERE id = ${later.id}`);
  await db().run(sql`DELETE FROM relay_outbox`);
  expect(await queueCompletions(db(), lastAt + DAY)).toBe(0);
});
