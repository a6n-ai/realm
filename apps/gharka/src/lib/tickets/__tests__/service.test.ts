import { env } from "cloudflare:test";
import { sql } from "drizzle-orm";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, ALL_MEALS, mealSizeStmts, TEST_ORG, days } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { eventMail } from "../../notify/templates";
import { createOrderService } from "../../orders/service";
import { createTicketSchema } from "../schemas";
import { createTicketService } from "../service";

const NOW = Date.parse("2026-12-08T06:00:00Z");
const owner = actorOf("usr_o", "Olive", "owner");
const db = () => getDb(env);
const tickets = (org = TEST_ORG) => createTicketService(db(), org, () => NOW);
const input = { customerId: "cus_a", subject: "Late lunch", category: "delivery" as const, subcategory: "late_delivery", priority: "normal" as const, body: "Lunch came at 3pm." };

const queued = async () =>
  (await db().all<{ event: string; key: string; payload: string }>(sql`SELECT event, idempotency_key AS key, payload FROM relay_outbox ORDER BY rowid`)).map((r) => ({
    event: r.event,
    key: r.key,
    ...(JSON.parse(r.payload) as Record<string, unknown>),
  }));
const create = async (over = {}) => {
  const res = await tickets().create({ ...input, ...over }, owner);
  if (!res.ok) throw new Error(res.code);
  return res.id;
};
const get = async (id: string) => (await tickets().get(id, owner.permissions))!;
const say = (id: string, kind: "reply" | "note" | "customer", body = "Sorry about that.") => tickets().addMessage({ id, kind, body }, owner);

beforeAll(applyMigrations);

beforeEach(async () => {
  await env.DB.batch([
    ...mealSizeStmts(NOW),
    ...["relay_outbox", "holidays", "customer_addresses", "customers", "members", "users"].map((t) => env.DB.prepare(`delete from ${t}`)),
    env.DB.prepare("insert into users (id, name, email, status, password_set, created_at, updated_at) values ('usr_o', 'Olive', 'o@x.io', 'active', 1, ?, ?)").bind(NOW, NOW),
    env.DB.prepare("insert into users (id, name, email, status, password_set, created_at, updated_at) values ('usr_x', 'Xen', 'x@x.io', 'active', 1, ?, ?)").bind(NOW, NOW),
    env.DB.prepare("insert into members (id, organization_id, user_id, role, created_at) values ('mem_o', ?, 'usr_o', 'owner', ?)").bind(TEST_ORG, NOW),
    env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name, email) values ('cus_a', ?, ?, ?, 'Asha', 'asha@x.io')").bind(NOW, NOW, TEST_ORG),
    env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name, email) values ('cus_b', ?, ?, ?, 'Bilal', null)").bind(NOW, NOW, TEST_ORG),
  ]);
});

test("a new ticket is open, owned by whoever logged it, and the customer is told", async () => {
  const id = await create();
  const t = await get(id);
  expect(t).toMatchObject({ status: "open", priority: "normal", ownerName: "Olive", customerName: "Asha", customerEmail: "asha@x.io" });
  expect(t.messages.map((m) => [m.authorType, m.body])).toEqual([["customer", "Lunch came at 3pm."]]);
  expect(await queued()).toMatchObject([{ event: "ticket_created", key: `ticket_created:${id}`, subject: "Late lunch" }]);
});

test("a reply is emailed with its text and hands the ticket to the customer; an internal note is never sent", async () => {
  const id = await create();
  await say(id, "note", "Driver was late again.");
  expect((await get(id)).status).toBe("open");
  expect(await queued()).toHaveLength(1);
  await say(id, "reply", "We are sorry.\nToday is free.");
  expect((await get(id)).status).toBe("waiting_on_customer");
  expect((await queued())[1]).toMatchObject({ event: "ticket_reply", subject: "Late lunch", reply: "We are sorry.\nToday is free." });
  await say(id, "customer", "Thank you.");
  expect((await get(id)).status).toBe("in_progress");
  expect((await get(id)).messages.map((m) => [m.authorType, m.internal])).toEqual([
    ["customer", false],
    ["staff", true],
    ["staff", false],
    ["customer", false],
  ]);
});

test("resolving mails once per resolve; a resolved ticket takes notes but no replies until reopened", async () => {
  const id = await create();
  await tickets().update({ id, status: "resolved" }, owner);
  await tickets().update({ id, status: "resolved" }, owner);
  expect((await get(id)).closedAt).toBe(NOW);
  expect(await say(id, "reply")).toEqual({ ok: false, code: "ticket_closed" });
  expect(await say(id, "customer")).toEqual({ ok: false, code: "ticket_closed" });
  expect(await say(id, "note")).toMatchObject({ ok: true });
  await tickets().update({ id, status: "in_progress" }, owner);
  expect((await get(id)).closedAt).toBeNull();
  await tickets().update({ id, status: "resolved" }, owner);
  expect((await queued()).map((m) => m.event)).toEqual(["ticket_created", "ticket_resolved", "ticket_resolved"]);
  expect((await get(id)).messages.filter((m) => m.authorType === "system").map((m) => m.body)).toEqual([
    "Status: Open → Resolved",
    "Status: Resolved → In progress",
    "Status: In progress → Resolved",
  ]);
});

test("closing a resolved ticket and resolving it again does not mail twice", async () => {
  const id = await create();
  for (const status of ["resolved", "closed", "resolved"] as const) await tickets().update({ id, status }, owner);
  expect((await queued()).map((m) => m.event)).toEqual(["ticket_created", "ticket_resolved"]);
});

test("a role with tickets only sees no phone, email or orders", async () => {
  await db().run(sql`UPDATE customers SET phone = '+971500000009' WHERE id = 'cus_a'`);
  const order = await createOrderService(db(), TEST_ORG, () => NOW).create({ customerId: "cus_a", mealSizeId: "msz_full", meals: ALL_MEALS, ...days(6), startDate: "2026-12-09" }, owner);
  if (!order.ok) throw new Error(order.code);
  const id = await create();
  expect(await tickets().get(id, ["ticket:read"])).toMatchObject({ customerName: "Asha", customerEmail: null, customerPhone: null, hasEmail: true });
  const form = await tickets().formData(["ticket:create"]);
  expect(form.customers.map((c) => c.phone)).toEqual([null, null]);
  expect(form.orders).toEqual([]);
  expect((await tickets().formData(owner.permissions)).orders).toHaveLength(1);
});

test("a customer with no email gets none", async () => {
  const id = await create({ customerId: "cus_b" });
  await say(id, "reply");
  expect(await queued()).toEqual([]);
});

test("the customer, order and owner must belong to this kitchen", async () => {
  expect(await tickets("org_other").create(input, owner)).toEqual({ ok: false, code: "invalid" });
  const order = await createOrderService(db(), TEST_ORG, () => NOW).create({ customerId: "cus_b", mealSizeId: "msz_full", meals: ALL_MEALS, ...days(6), startDate: "2026-12-09" }, owner);
  if (!order.ok) throw new Error(order.code);
  expect(await tickets().create({ ...input, orderId: order.id }, owner)).toEqual({ ok: false, code: "invalid" });
  const id = await create({ customerId: "cus_b", orderId: order.id });
  expect(await tickets().update({ id, ownerId: "usr_x" }, owner)).toEqual({ ok: false, code: "invalid" });
  expect(await tickets("org_other").get(id, owner.permissions)).toBeNull();
  expect(await tickets("org_other").addMessage({ id, kind: "note", body: "x" }, owner)).toEqual({ ok: false, code: "not_found" });
  expect(await tickets("org_other").update({ id, status: "closed" }, owner)).toEqual({ ok: false, code: "not_found" });
});

test("the list splits by status and searches subject and customer", async () => {
  const first = await create();
  const second = await create({ customerId: "cus_b", subject: "Leaking box" });
  await say(second, "reply");
  const subjects = async (tab: "open" | "waiting" | "resolved" | "all", q?: string) => (await tickets().list({ tab, q, page: 1 })).rows.map((r) => r.subject);
  expect(await subjects("open")).toEqual(["Late lunch"]);
  expect(await subjects("waiting")).toEqual(["Leaking box"]);
  expect(await subjects("all", "bilal")).toEqual(["Leaking box"]);
  await tickets().update({ id: first, status: "closed" }, owner);
  expect(await subjects("resolved")).toEqual(["Late lunch"]);
  expect(await tickets().counts()).toEqual({ open: 0, waiting: 1, resolved: 1, all: 2 });
});

test("a subcategory from another category is refused, and the subject stays on one line", async () => {
  expect(await tickets().create(createTicketSchema.parse({ ...input, subcategory: "leaking" }), owner)).toEqual({ ok: false, code: "invalid" });
  expect(createTicketSchema.parse({ ...input, subject: " Late\n lunch " }).subject).toBe("Late lunch");
});

test("ticket emails ask the customer to call, with or without a kitchen phone", () => {
  const kitchen = { name: "Gharka", phone: "+97150000000" } as never;
  const mail = eventMail("ticket_reply", { subject: "Late lunch", reply: "Sorry.\n<b>" }, { name: "Asha", kitchen });
  expect(mail.html).toContain("Sorry.<br>&lt;b&gt;");
  expect(mail.text).toContain("call or message us on +97150000000");
  expect(eventMail("ticket_created", { subject: "Late lunch" }, { name: "Asha", kitchen: { name: "Gharka" } as never }).text).toContain("call or message us.");
});

test("the owner can be cleared again", async () => {
  const id = await create();
  expect(await tickets().update({ id, ownerId: null }, owner)).toEqual({ ok: true, id });
  expect((await get(id)).ownerId).toBeNull();
});

test("priority and category filters narrow rows and pages, and a page past the end shows the last", async () => {
  const seed = (org: string, customer: string, count: number) =>
    env.DB.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${count})
      INSERT INTO tickets (id, created_at, updated_at, organization_id, customer_id, subject, category, last_message_at)
      SELECT '${org}_' || i, i, i, '${org}', '${customer}', 'T' || i, 'delivery', i FROM n`);
  await env.DB.batch([
    env.DB.prepare("insert or ignore into organizations (id, name, slug, created_at) values ('org_c2', 'C2', 'c2', ?)").bind(NOW),
    env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name) values ('cus_c2', 1, 1, 'org_c2', 'Other')"),
    seed(TEST_ORG, "cus_a", 26),
    seed("org_c2", "cus_c2", 30),
    env.DB.prepare("update tickets set priority = 'urgent' where id = ?").bind(`${TEST_ORG}_3`),
    env.DB.prepare("update tickets set category = 'billing' where id = ?").bind(`${TEST_ORG}_4`),
  ]);
  expect(await tickets().list({ tab: "all", page: 9 })).toMatchObject({ page: 2, pages: 2, rows: [{ subject: "T1" }] });
  expect(await tickets().list({ tab: "all", priority: "urgent", page: 9 })).toMatchObject({ page: 1, pages: 1, rows: [{ subject: "T3" }] });
  expect(await tickets().list({ tab: "all", category: "billing", page: 1 })).toMatchObject({ pages: 1, rows: [{ subject: "T4" }] });
});
