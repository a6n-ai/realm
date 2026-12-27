import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, ALL_MEALS, mealSizeStmts, TEST_ORG, days } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { createOrderService } from "../../orders/service";
import { createPaymentService } from "../service";

const NOW = Date.parse("2026-12-08T06:00:00Z");
const owner = actorOf("usr_o", "Olive", "owner");
const svc = (now = NOW) => createPaymentService(getDb(env), TEST_ORG, () => now);
let orderId: string;
const queued = async () => (await env.DB.prepare("select count(*) as n from relay_outbox where event = 'payment_reminder'").first<{ n: number }>())!.n;

beforeAll(applyMigrations);

beforeEach(async () => {
  await env.DB.batch([
    ...mealSizeStmts(NOW),
    env.DB.prepare("delete from relay_outbox"),
    env.DB.prepare("delete from customers"),
    env.DB.prepare("delete from users"),
    env.DB.prepare("insert into users (id, name, email, status, created_at, updated_at) values ('usr_o', 'Olive', 'o@x.io', 'active', ?, ?)").bind(NOW, NOW),
    env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name, phone, email) values ('cus_a', ?, ?, ?, 'Asha', '0501234567', 'a@x.io')").bind(NOW, NOW, TEST_ORG),
  ]);
  const res = await createOrderService(getDb(env), TEST_ORG, () => NOW).create({ customerId: "cus_a", mealSizeId: "msz_full", meals: ALL_MEALS, ...days(6), startDate: "2026-12-09" }, owner);
  if (!res.ok) throw new Error(res.code);
  orderId = res.id;
});

test("a reminder is queued once a day while money is owed", async () => {
  expect(await svc().remind(orderId, owner)).toEqual({ ok: true });
  expect(await svc().remind(orderId, owner)).toEqual({ ok: false, code: "already_reminded" });
  expect(await queued()).toBe(1);
  expect(await svc(NOW + 86_400_000).remind(orderId, owner)).toEqual({ ok: true });
  expect(await queued()).toBe(2);
});

test("nothing owed, or no email, sends nothing", async () => {
  await env.DB.prepare("update customers set email = null").run();
  expect(await svc().remind(orderId, owner)).toEqual({ ok: false, code: "no_email" });
  await env.DB.prepare("update customers set email = 'a@x.io'").run();
  await svc().record({ orderId, method: "cash", amountAed: 540 } as never, owner);
  expect(await svc().remind(orderId, owner)).toEqual({ ok: false, code: "nothing_owed" });
  expect(await queued()).toBe(0);
});

test("the reminder states what is still owed, not the whole total", async () => {
  await svc().record({ orderId, method: "cash", amountAed: 400 } as never, owner);
  await svc().remind(orderId, owner);
  const row = await env.DB.prepare("select payload, (select total from orders) as total from relay_outbox where event = 'payment_reminder'").first<{ payload: string; total: number }>();
  expect(JSON.parse(row!.payload).total).toBe(row!.total - 40_000);
});

test("the day is the kitchen's, not UTC's", async () => {
  // 20:00 in Dubai, then 02:00 the next morning: the same UTC date, two local days.
  expect(await svc(Date.parse("2026-12-08T16:00:00Z")).remind(orderId, owner)).toEqual({ ok: true });
  expect(await svc(Date.parse("2026-12-08T22:00:00Z")).remind(orderId, owner)).toEqual({ ok: true });
});
