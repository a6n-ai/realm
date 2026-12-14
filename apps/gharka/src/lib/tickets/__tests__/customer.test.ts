import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { mealSizeStmts, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { linkCustomer } from "../../subscribe/customer";
import { createTicketService } from "../service";
import { MAX_OPEN, myReplyTimes, myTicket, myTickets, openTicket, rateMine, replyToMine } from "../customer";
import { openTicketSchema, rateTicketSchema } from "../schemas";

const NOW = Date.parse("2026-12-08T06:00:00Z");
const db = () => getDb(env);
const asha = { id: "usr_a", email: "asha@x.io", name: "Asha", emailVerified: true };
const bela = { id: "usr_b", email: "bela@x.io", name: "Bela", emailVerified: true };
const staff = { userId: "usr_s", name: "Staff", organizationId: TEST_ORG, role: "owner", permissions: [] } as never;
const ask = { subject: "Late lunch", category: "delivery" as const, body: "Lunch came at 3pm." };
const linked = async (u: typeof asha) => {
  const r = await linkCustomer(db(), TEST_ORG, u);
  if (!r.ok) throw new Error(r.code);
  return r.customerId;
};

beforeAll(applyMigrations);
beforeEach(async () => {
  await env.DB.batch([
    ...mealSizeStmts(NOW),
    env.DB.prepare("delete from ticket_messages"),
    env.DB.prepare("delete from tickets"),
    env.DB.prepare("delete from customer_addresses"),
    env.DB.prepare("delete from customers"),
    env.DB.prepare("delete from audit_log"),
    env.DB.prepare("delete from users"),
    ...[asha, bela, { id: "usr_s", name: "Staff", email: "s@x.io" }].map((u) =>
      env.DB.prepare("insert into users (id, name, email, email_verified, status, created_at, updated_at) values (?, ?, ?, 1, 'active', ?, ?)").bind(u.id, u.name, u.email, NOW, NOW),
    ),
  ]);
});

test("a customer opens a request and sees it with their own words", async () => {
  const me = await linked(asha);
  const res = await openTicket(db(), TEST_ORG, me, asha.id, ask, () => NOW);
  if (!res.ok) throw new Error(res.code);
  expect(await myTickets(db(), TEST_ORG, me)).toMatchObject([{ id: res.id, subject: "Late lunch", category: "Delivery", status: "open" }]);
  const t = await myTicket(db(), TEST_ORG, me, res.id);
  expect(t?.messages).toMatchObject([{ mine: true, body: "Lunch came at 3pm." }]);
  expect(t?.canReply).toBe(true);
});

test("staff notes stay hidden, staff replies show and hand the ticket to the customer", async () => {
  const me = await linked(asha);
  const res = await openTicket(db(), TEST_ORG, me, asha.id, ask, () => NOW);
  if (!res.ok) throw new Error(res.code);
  const staffSide = createTicketService(db(), TEST_ORG, () => NOW + 1000);
  await staffSide.addMessage({ id: res.id, kind: "note", body: "Driver was sick, do not say" }, staff);
  await staffSide.addMessage({ id: res.id, kind: "reply", body: "Sorry, credited." }, staff);
  const t = await myTicket(db(), TEST_ORG, me, res.id);
  expect(t?.messages.map((m) => m.body)).toEqual(["Lunch came at 3pm.", "Sorry, credited."]);
  expect(t?.status).toBe("answered");
  expect(JSON.stringify(t)).not.toContain("Driver was sick");
});

test("a customer reply goes back to staff and a resolved ticket refuses it", async () => {
  const me = await linked(asha);
  const res = await openTicket(db(), TEST_ORG, me, asha.id, ask, () => NOW);
  if (!res.ok) throw new Error(res.code);
  await createTicketService(db(), TEST_ORG, () => NOW + 1000).addMessage({ id: res.id, kind: "reply", body: "Sorry." }, staff);
  expect((await replyToMine(db(), TEST_ORG, me, asha, { id: res.id, body: "Thanks" }, () => NOW + 2000)).ok).toBe(true);
  expect((await myTicket(db(), TEST_ORG, me, res.id))?.status).toBe("open");
  await createTicketService(db(), TEST_ORG, () => NOW + 3000).update({ id: res.id, status: "resolved" }, staff);
  expect(await replyToMine(db(), TEST_ORG, me, asha, { id: res.id, body: "More" }, () => NOW + 4000)).toEqual({ ok: false, code: "ticket_closed" });
});

test("another customer sees nothing and cannot reply", async () => {
  const mine = await linked(asha);
  const other = await linked(bela);
  const res = await openTicket(db(), TEST_ORG, mine, asha.id, ask, () => NOW);
  if (!res.ok) throw new Error(res.code);
  expect(await myTickets(db(), TEST_ORG, other)).toEqual([]);
  expect(await myTicket(db(), TEST_ORG, other, res.id)).toBeNull();
  expect(await replyToMine(db(), TEST_ORG, other, bela, { id: res.id, body: "Hi" })).toEqual({ ok: false, code: "not_found" });
  expect((await env.DB.prepare("select count(*) as n from ticket_messages").first<{ n: number }>())!.n).toBe(1);
});

test("a plan that is not theirs cannot be attached, and open requests are capped", async () => {
  const me = await linked(asha);
  expect(await openTicket(db(), TEST_ORG, me, asha.id, { ...ask, orderId: "ord_nope" })).toEqual({ ok: false, code: "invalid" });
  for (let i = 0; i < MAX_OPEN; i++) expect((await openTicket(db(), TEST_ORG, me, asha.id, ask, () => NOW + i)).ok).toBe(true);
  expect(await openTicket(db(), TEST_ORG, me, asha.id, ask)).toEqual({ ok: false, code: "too_many" });
});

test("a sub-category is kept in plain words, and one from another category is refused", async () => {
  const me = await linked(asha);
  expect(await openTicket(db(), TEST_ORG, me, asha.id, openTicketSchema.parse({ ...ask, subcategory: "refund" }))).toEqual({ ok: false, code: "invalid" });
  await openTicket(db(), TEST_ORG, me, asha.id, openTicketSchema.parse({ ...ask, subcategory: "late_delivery" }), () => NOW);
  expect(await myTickets(db(), TEST_ORG, me)).toMatchObject([{ subcategory: "Late delivery" }]);
});

test("an internal note or status change does not move the reply time", async () => {
  const me = await linked(asha);
  const other = await linked(bela);
  const a = await openTicket(db(), TEST_ORG, me, asha.id, ask, () => NOW);
  const b = await openTicket(db(), TEST_ORG, me, asha.id, ask, () => NOW + 1);
  const c = await openTicket(db(), TEST_ORG, other, bela.id, ask, () => NOW + 2);
  if (!a.ok || !b.ok || !c.ok) throw new Error("open failed");

  await createTicketService(db(), TEST_ORG, () => NOW + 500).addMessage({ id: a.id, kind: "reply", body: "Checking." }, staff);
  await createTicketService(db(), TEST_ORG, () => NOW + 1000).addMessage({ id: a.id, kind: "reply", body: "On the way." }, staff);
  await createTicketService(db(), TEST_ORG, () => NOW + 2000).addMessage({ id: a.id, kind: "note", body: "Internal note." }, staff);
  await createTicketService(db(), TEST_ORG, () => NOW + 3000).update({ id: a.id, status: "resolved" }, staff);
  await createTicketService(db(), TEST_ORG, () => NOW + 4000).addMessage({ id: c.id, kind: "reply", body: "Other customer." }, staff);

  expect(await myReplyTimes(db(), TEST_ORG, me)).toEqual({ [a.id]: NOW + 1000 });
});

test("only the ticket's customer can rate once resolved or closed, re-rating replaces, and reopening keeps the rating", async () => {
  const me = await linked(asha);
  const other = await linked(bela);
  const res = await openTicket(db(), TEST_ORG, me, asha.id, ask, () => NOW);
  if (!res.ok) throw new Error(res.code);

  expect((await myTicket(db(), TEST_ORG, me, res.id))?.canRate).toBe(false);
  expect(await rateMine(db(), TEST_ORG, me, { id: res.id, rating: 5 }, () => NOW + 1000)).toEqual({ ok: false, code: "not_done" });

  await createTicketService(db(), TEST_ORG, () => NOW + 2000).update({ id: res.id, status: "resolved" }, staff);
  expect(await rateMine(db(), TEST_ORG, other, { id: res.id, rating: 5 }, () => NOW + 3000)).toEqual({ ok: false, code: "not_found" });
  expect((await myTicket(db(), TEST_ORG, me, res.id))?.canRate).toBe(true);

  expect(await rateMine(db(), TEST_ORG, me, { id: res.id, rating: 4, note: "Helpful" }, () => NOW + 4000)).toEqual({ ok: true });
  expect(await rateMine(db(), TEST_ORG, me, { id: res.id, rating: 2, note: "Slow follow-up" }, () => NOW + 5000)).toEqual({ ok: true });

  expect(await myTicket(db(), TEST_ORG, me, res.id)).toMatchObject({ rating: 2, ratingNote: "Slow follow-up", canRate: true });
  expect(await createTicketService(db(), TEST_ORG).get(res.id, [])).toMatchObject({ rating: 2, ratingNote: "Slow follow-up", ratedAt: NOW + 5000 });

  await createTicketService(db(), TEST_ORG, () => NOW + 6000).update({ id: res.id, status: "in_progress" }, staff);
  expect(await myTicket(db(), TEST_ORG, me, res.id)).toMatchObject({ rating: 2, ratingNote: "Slow follow-up", canRate: false });
  expect(await rateMine(db(), TEST_ORG, me, { id: res.id, rating: 5 }, () => NOW + 7000)).toEqual({ ok: false, code: "not_done" });
  expect(await createTicketService(db(), TEST_ORG).get(res.id, [])).toMatchObject({ rating: 2, ratingNote: "Slow follow-up", ratedAt: NOW + 5000 });
});

test("rateTicketSchema allows 1 to 5 stars and refuses 0 and 6", () => {
  expect(rateTicketSchema.safeParse({ id: "tkt_1", rating: 0 }).success).toBe(false);
  expect(rateTicketSchema.safeParse({ id: "tkt_1", rating: 6 }).success).toBe(false);
  expect(rateTicketSchema.safeParse({ id: "tkt_1", rating: 3.5 }).success).toBe(false);
  expect(rateTicketSchema.parse({ id: "tkt_1", rating: 5, note: "  Great  " })).toEqual({ id: "tkt_1", rating: 5, note: "Great" });
});
