import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, ALL_MEALS, mealSizeStmts, orgStmt, TEST_ORG, days, dayPick } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { createAuth } from "../../auth";
import { getSession } from "../../auth/session";
import { signUpCustomer } from "../../auth/sign-up";
import { memoryMailer } from "../../mail/memory-mailer";
import { createOrderService } from "../../orders/service";
import { setCardNeedsApproval } from "../../payments/card-approval";
import { createPaymentService } from "../../payments/service";
import { settleStripe } from "../../payments/settle";
import { setCod } from "../../payments/cod";
import { changeMyDay, changeMyDays, myDayMeals, linkCustomer, myDeliveries, myPlans, overlaps, placeOrder, profileOf, saveDelivery } from "../customer";
import { overlapSchema } from "../schemas";

// Tue 8 Dec 2026, 10:00 in Dubai.
const NOW = Date.parse("2026-12-08T06:00:00Z");
const db = () => getDb(env);
const asha = { id: "usr_a", email: "asha@x.io", name: "Asha", emailVerified: true };
const bela = { id: "usr_b", email: "bela@x.io", name: "Bela", emailVerified: true };
const address = { label: "Home", building: "Villa 12", area: "Al Barsha", emirate: "Dubai" as const };
const count = async (table: string) => (await env.DB.prepare(`select count(*) as n from ${table}`).first<{ n: number }>())!.n;
const record = (id: string, over: { email?: string; phone?: string; userId?: string }) =>
  env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name, email, phone, user_id) values (?, ?, ?, ?, 'Staff typed', ?, ?, ?)")
    .bind(id, NOW, NOW, TEST_ORG, over.email ?? null, over.phone ?? null, over.userId ?? null)
    .run();
const linked = async (user = asha) => {
  const res = await linkCustomer(db(), TEST_ORG, user);
  if (!res.ok) throw new Error(res.code);
  return res.customerId;
};

beforeAll(applyMigrations);

beforeEach(async () => {
  await env.DB.batch([
    ...mealSizeStmts(NOW),
    env.DB.prepare("delete from customer_addresses"),
    env.DB.prepare("delete from customers"),
    env.DB.prepare("delete from audit_log"),
    env.DB.prepare("delete from integrations_config"),
    env.DB.prepare("delete from members"),
    env.DB.prepare("delete from users"),
    ...[asha, bela].map((u) =>
      env.DB.prepare("insert into users (id, name, email, email_verified, status, created_at, updated_at) values (?, ?, ?, 1, 'active', ?, ?)").bind(u.id, u.name, u.email, NOW, NOW),
    ),
  ]);
});

test("an unverified address links and creates nothing", async () => {
  await record("cus_1", { email: asha.email });
  expect(await linkCustomer(db(), TEST_ORG, { ...asha, emailVerified: false })).toEqual({ ok: false, code: "unverified" });
  expect(await env.DB.prepare("select user_id from customers where id = 'cus_1'").first()).toEqual({ user_id: null });
  expect(await count("customers")).toBe(1);
});

test("the unclaimed record with the same address is linked", async () => {
  await record("cus_1", { email: asha.email });
  expect(await linked()).toBe("cus_1");
  expect(await count("customers")).toBe(1);
});

test("a record another account owns is not taken over", async () => {
  await record("cus_1", { email: asha.email, userId: bela.id });
  expect(await linkCustomer(db(), TEST_ORG, asha)).toEqual({ ok: false, code: "conflict" });
  expect(await env.DB.prepare("select user_id from customers where id = 'cus_1'").first()).toEqual({ user_id: bela.id });
});

test("two tabs signing in at once leave one record", async () => {
  const [a, b] = await Promise.all([linkCustomer(db(), TEST_ORG, asha), linkCustomer(db(), TEST_ORG, asha)]);
  expect(a).toEqual(b);
  expect(await count("customers")).toBe(1);
});

test("a phone written another way still belongs to its record", async () => {
  await record("cus_1", { phone: "+971501234567" });
  const id = await linked();
  expect(await saveDelivery(db(), TEST_ORG, id, asha.id, { phone: "050-123-4567", address })).toEqual({ ok: false, code: "phone_taken" });
  expect((await profileOf(db(), TEST_ORG, id)).address).toBeNull();
});

test("the phone can be changed, the rest staff typed is kept, and the address becomes the default", async () => {
  await record("cus_1", { email: asha.email, phone: "0509999999" });
  const id = await linked();
  expect(await saveDelivery(db(), TEST_ORG, id, asha.id, { phone: "0501111111", address })).toEqual({ ok: true });
  await saveDelivery(db(), TEST_ORG, id, asha.id, { phone: "0501111111", address });
  expect(await profileOf(db(), TEST_ORG, id)).toMatchObject({ name: "Staff typed", phone: "+971501111111", address: { building: "Villa 12" } });
  expect(await count("customer_addresses")).toBe(1);
});

test("a customer sees only their own plans, without staff fields", async () => {
  const mine = await linked(asha);
  const theirs = await linked(bela);
  const made = await createOrderService(db(), TEST_ORG, () => NOW).create(
    { customerId: mine, mealSizeId: "msz_full", meals: ALL_MEALS, ...days(6), startDate: "2026-12-09", notes: "staff only" },
    actorOf(asha.id, "Asha", "owner"),
  );
  expect(made.ok).toBe(true);
  const [plan] = await myPlans(db(), TEST_ORG, mine, () => NOW);
  expect(plan).toMatchObject({ planName: "Balanced", startDate: "2026-12-09", lastDate: "2026-12-15", remaining: 6, totalAed: 540 });
  expect(plan).not.toHaveProperty("notes");
  expect(await myPlans(db(), TEST_ORG, theirs, () => NOW)).toEqual([]);
});

const orderFor = async (customerId: string) => {
  const made = await createOrderService(db(), TEST_ORG, () => NOW).create({ customerId, mealSizeId: "msz_full", meals: ALL_MEALS, ...days(6), startDate: "2026-12-09" }, actorOf(asha.id, "Asha", "owner"));
  if (!made.ok) throw new Error(made.code);
  return made.id;
};

test("a plan shows its size's current name, and renews by key", async () => {
  const mine = await linked(asha);
  await orderFor(mine);
  const plan = async () => (await myPlans(db(), TEST_ORG, mine, () => NOW))[0];
  expect(await plan()).toMatchObject({ portion: "Medium" });
  expect((await plan()).renew).toContain("portion=medium&");
  // The same six days on the same weekdays, as a period pick.
  expect((await plan()).renew).toContain("period=dur_day&set=mon%2Ctue%2Cwed%2Cthu%2Cfri%2Csat&n=6");
  await env.DB.prepare("update duration_packages set active = 0").run();
  // No period sells it now, so the plan page says the choices changed.
  expect((await plan()).renew).toContain("&days=6");
  await env.DB.prepare("update portion_sizes set name = 'Regular' where key = 'medium'").run();
  expect(await plan()).toMatchObject({ portion: "Regular" });
  await env.DB.prepare("delete from portion_sizes where key = 'medium'").run();
  expect(await plan()).toMatchObject({ portion: "" });
});

test("a plan is over once its last delivery day has passed, unless a paused day is still to come", async () => {
  const mine = await linked(asha);
  const id = await orderFor(mine);
  const over = async (day: string) => (await myPlans(db(), TEST_ORG, mine, () => Date.parse(`${day}T06:00:00Z`)))[0].over;
  expect(await over("2026-12-15")).toBe(false);
  expect(await over("2026-12-16")).toBe(true);
  await env.DB.prepare("update deliveries set status = 'paused' where order_id = ? and date = '2026-12-15'").bind(id).run();
  expect(await over("2026-12-15")).toBe(false);
  await env.DB.prepare("update orders set status = 'cancelled' where id = ?").bind(id).run();
  expect(await over("2026-12-16")).toBe(false);
});

test("a customer pauses and resumes a day of their own plan before its cut-off", async () => {
  const mine = await linked(asha);
  const orderId = await orderFor(mine);
  const paused = await changeMyDay(db(), TEST_ORG, mine, asha, { orderId, date: "2026-12-09", action: "pause" }, () => NOW);
  expect(paused).toEqual({ ok: true, id: orderId });
  const after = await myDeliveries(db(), TEST_ORG, mine, orderId, () => NOW);
  expect(after?.deliveries.find((d) => d.date === "2026-12-09")).toMatchObject({ status: "paused", canResume: true, canPause: false });
  expect(after?.deliveries.at(-1)).toMatchObject({ date: "2026-12-16", status: "scheduled", makeup: true });
  expect(await changeMyDay(db(), TEST_ORG, mine, asha, { orderId, date: "2026-12-09", action: "resume" }, () => NOW)).toEqual({ ok: true, id: orderId });
  expect((await myDeliveries(db(), TEST_ORG, mine, orderId, () => NOW))?.deliveries.map((d) => d.date).at(-1)).toBe("2026-12-15");
});

test("a day moves to a chosen later date, and only to a free delivery day", async () => {
  const mine = await linked(asha);
  const orderId = await orderFor(mine);
  const move = (to?: string) => changeMyDay(db(), TEST_ORG, mine, asha, { orderId, date: "2026-12-09", action: "move", to }, () => NOW);
  const targets = (await myDeliveries(db(), TEST_ORG, mine, orderId, () => NOW))!.moveTo;
  // Sunday the 20th is not a delivery day, the 11th is already booked.
  expect(targets).toContain("2026-12-18");
  expect(targets).not.toContain("2026-12-20");
  expect(targets).not.toContain("2026-12-11");
  for (const bad of [undefined, "2026-12-11", "2026-12-20", "2026-12-08"]) expect(await move(bad)).toEqual({ ok: false, code: "bad_day" });
  expect(await move("2026-12-18")).toEqual({ ok: true, id: orderId });
  const after = (await myDeliveries(db(), TEST_ORG, mine, orderId, () => NOW))!.deliveries;
  expect(after.find((d) => d.date === "2026-12-09")).toMatchObject({ status: "paused", movedTo: "2026-12-18" });
  expect(after.at(-1)).toMatchObject({ date: "2026-12-18", status: "scheduled", makeup: true });
});

test("a day's dishes are only shown once the week is released, and only to the owner", async () => {
  const mine = await linked(asha);
  const theirs = await linked(bela);
  const orderId = await orderFor(mine);
  expect(await myDayMeals(db(), TEST_ORG, mine, orderId, "2026-12-09", () => NOW)).toBeNull();
  expect(await myDayMeals(db(), TEST_ORG, theirs, orderId, "2026-12-09", () => NOW)).toBeNull();
});

test("several days pause and resume in one go, each with its add-back day", async () => {
  const mine = await linked(asha);
  const orderId = await orderFor(mine);
  const go = (pause: string[], resume: string[]) => changeMyDays(db(), TEST_ORG, mine, asha, { orderId, pause, resume }, () => NOW);
  expect(await go(["2026-12-10", "2026-12-09"], [])).toEqual({ ok: true, done: 2 });
  const paused = (await myDeliveries(db(), TEST_ORG, mine, orderId, () => NOW))!.deliveries;
  expect(paused.filter((d) => d.status === "paused").map((d) => d.date)).toEqual(["2026-12-09", "2026-12-10"]);
  expect(paused.filter((d) => d.makeup)).toHaveLength(2);
  expect(await go([], ["2026-12-09", "2026-12-10"])).toEqual({ ok: true, done: 2 });
  expect((await myDeliveries(db(), TEST_ORG, mine, orderId, () => NOW))!.deliveries.every((d) => d.status === "scheduled" && !d.makeup)).toBe(true);
});

test("a paused day can be moved again, and a refused date leaves it paused", async () => {
  const mine = await linked(asha);
  const orderId = await orderFor(mine);
  const change = (action: "pause" | "move", to?: string) => changeMyDay(db(), TEST_ORG, mine, asha, { orderId, date: "2026-12-09", action, to }, () => NOW);
  await change("pause");
  expect(await change("move", "2026-12-20")).toEqual({ ok: false, code: "bad_day" });
  expect(await change("move", "2026-12-18")).toEqual({ ok: true, id: orderId });
  const after = (await myDeliveries(db(), TEST_ORG, mine, orderId, () => NOW))!.deliveries;
  expect(after.find((d) => d.date === "2026-12-09")).toMatchObject({ status: "paused", movedTo: "2026-12-18" });
  expect(after.filter((d) => d.status === "scheduled")).toHaveLength(6);
});

test("two pauses of one day at once make one add-back day and one log line", async () => {
  const mine = await linked(asha);
  const orderId = await orderFor(mine);
  const go = () => changeMyDay(db(), TEST_ORG, mine, asha, { orderId, date: "2026-12-09", action: "pause" }, () => NOW);
  const results = await Promise.all([go(), go()]);
  expect(results.filter((r) => r.ok)).toHaveLength(1);
  expect(await count("deliveries")).toBe(7);
  expect((await env.DB.prepare("select count(*) as n from order_activity where type = 'paused'").first<{ n: number }>())!.n).toBe(1);
});

test("after the cut-off a day can neither be paused nor offered for pausing", async () => {
  const mine = await linked(asha);
  const orderId = await orderFor(mine);
  const late = () => Date.parse("2026-12-08T18:00:00Z");
  expect(await changeMyDay(db(), TEST_ORG, mine, asha, { orderId, date: "2026-12-09", action: "pause" }, late)).toEqual({ ok: false, code: "too_late" });
  expect((await myDeliveries(db(), TEST_ORG, mine, orderId, late))?.deliveries[0]).toMatchObject({ canPause: false, canResume: false });
});

test("a customer can neither read nor change another customer's plan", async () => {
  const mine = await linked(asha);
  const theirs = await linked(bela);
  const orderId = await orderFor(mine);
  expect(await myDeliveries(db(), TEST_ORG, theirs, orderId, () => NOW)).toBeNull();
  expect(await changeMyDay(db(), TEST_ORG, theirs, bela, { orderId, date: "2026-12-09", action: "pause" }, () => NOW)).toEqual({ ok: false, code: "not_found" });
  expect((await myDeliveries(db(), TEST_ORG, mine, orderId, () => NOW))?.deliveries[0]).toMatchObject({ status: "scheduled" });
});

test("linking and saving details never write an order or a payment", async () => {
  const id = await linked();
  await saveDelivery(db(), TEST_ORG, id, asha.id, { phone: "0501111111", address });
  expect([await count("orders"), await count("payments")]).toEqual([0, 0]);
});

// The rule above depends on better-auth setting the flag; if it did not, no customer could ever be linked.
test("signing in with the emailed code verifies the address", async () => {
  const email = "new@x.io";
  await signUpCustomer(env, { email, name: "New", turnstileToken: "t" }, "9.9.9.9", async () => true);
  await expect.poll(() => memoryMailer.lastCode(email)).toBeDefined();
  const auth = await createAuth(env);
  const res = await auth.api.signInEmailOTP({ body: { email, otp: memoryMailer.lastCode(email)! }, returnHeaders: true });
  const cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const user = await getSession(env, new Headers({ cookie }));
  expect(user?.emailVerified).toBe(true);
  expect((await linkCustomer(db(), TEST_ORG, user!)).ok).toBe(true);
});

test("a customer can correct the name on a record they made, never one staff typed", async () => {
  const own = await linked(asha);
  await saveDelivery(db(), TEST_ORG, own, asha.id, { name: "Asha K", phone: "0501111111", address });
  expect(await profileOf(db(), TEST_ORG, own)).toMatchObject({ name: "Asha K", ownName: true });

  await record("cus_s", { email: bela.email });
  const staffs = await linked(bela);
  await saveDelivery(db(), TEST_ORG, staffs, bela.id, { name: "Other", phone: "0502222222", address });
  expect(await profileOf(db(), TEST_ORG, staffs)).toMatchObject({ name: "Staff typed", ownName: false });
});

// The date walk in deliveryDates never ends on a date that is not on the calendar.
test("a date that does not exist is refused before any date walk", () => {
  for (const start of ["2026-00-00", "2026-02-30", "2026-13-01"]) expect(overlapSchema.safeParse({ ...dayPick(6), start }).success).toBe(false);
  expect(overlapSchema.safeParse({ ...dayPick(6), start: "2026-12-09" }).success).toBe(true);
});

test("overlaps sees a running plan's delivery window, and nobody else's", async () => {
  const mine = await linked(asha);
  const theirs = await linked(bela);
  await createOrderService(db(), TEST_ORG, () => NOW).create(
    { customerId: mine, mealSizeId: "msz_full", meals: ALL_MEALS, ...days(6), startDate: "2026-12-09" },
    actorOf(asha.id, "Asha", "owner"),
  );
  expect(await overlaps(db(), TEST_ORG, mine, ["2026-12-12", "2026-12-20"])).toBe(true);
  expect(await overlaps(db(), TEST_ORG, mine, ["2026-12-16", "2026-12-22"])).toBe(false);
  expect(await overlaps(db(), TEST_ORG, theirs, ["2026-12-12", "2026-12-20"])).toBe(false);
});

const pick = { mealSizeId: "msz_full", ...dayPick(6), start: "2026-12-14", meals: ["breakfast", "mid_morning", "lunch", "evening_snack", "dinner"] };
const staff = actorOf(bela.id, "Bela", "owner");
const ready = async () => {
  const id = await linked();
  await saveDelivery(db(), TEST_ORG, id, asha.id, { phone: "0501234567", address });
  await setCod(db(), TEST_ORG, true);
  return id;
};
const place = (id: string, over: Partial<typeof pick> = {}) => placeOrder(db(), TEST_ORG, id, asha, { ...pick, ...over }, () => NOW);
const orderRow = () => env.DB.prepare("select status, payment_status, source, owner_id, start_date, total from orders").first();

test("a card order needs card payment open, whatever cash on delivery says", async () => {
  const id = await ready();
  const card = { ...pick, payBy: "card" as const };
  expect(await placeOrder(db(), TEST_ORG, id, asha, card, () => NOW)).toEqual({ ok: false, code: "invalid" });
  await setCod(db(), TEST_ORG, false);
  expect(await placeOrder(db(), TEST_ORG, id, asha, pick, () => NOW, true)).toEqual({ ok: false, code: "invalid" });
  expect(await placeOrder(db(), TEST_ORG, id, asha, card, () => NOW, true)).toMatchObject({ ok: true });
  expect(await orderRow()).toMatchObject({ status: "pending", payment_status: "unpaid" });
});

test("a cash order waits, unowned and priced by the server, with nothing to cook", async () => {
  const id = await ready();
  expect(await place(id)).toEqual({ ok: true, id: expect.any(String), earnCoins: 0 });
  expect(await orderRow()).toEqual({ status: "pending", payment_status: "unpaid", source: "website", owner_id: null, start_date: "2026-12-14", total: 9000 * 6 });
  expect(await count("deliveries")).toBe(0);
  expect((await myPlans(db(), TEST_ORG, id, () => NOW))[0]).toMatchObject({ status: "pending", lastDate: null, remaining: 0 });
});

test("a placed order says the coins it earns on payment, and so does the customer's plan card, until it is paid", async () => {
  const id = await ready();
  await env.DB.prepare("delete from app_settings").run();
  expect(await place(id)).toMatchObject({ ok: true, earnCoins: 0 });
  await env.DB.batch([env.DB.prepare("update orders set status = 'cancelled'"), env.DB.prepare("insert into app_settings (id, created_at, updated_at, organization_id, time_zone, delivery_days, cutoff_hour, coin_value_fils, coin_earn_bps) values ('set_e', ?, ?, ?, 'Asia/Dubai', 'mon,tue,wed,thu,fri', 12, 10, 200)").bind(NOW, NOW, TEST_ORG)]);
  // AED 540 at 2%, 10 fils a coin.
  const made = await place(id);
  expect(made).toMatchObject({ ok: true, earnCoins: 108 });
  const mine = async () => (await myPlans(db(), TEST_ORG, id, () => NOW)).find((p) => p.id === (made as { id: string }).id);
  expect(await mine()).toMatchObject({ earnCoins: 108 });
  await env.DB.prepare("update orders set payment_status = 'paid'").run();
  expect(await mine()).toMatchObject({ earnCoins: 0 });
  await env.DB.prepare("delete from app_settings").run();
});

test("the picked meals are stored and priced by the server", async () => {
  const id = await ready();
  expect(await place(id, { meals: ["dinner", "lunch"] })).toMatchObject({ ok: true });
  expect(await env.DB.prepare("select meals, total from orders").first()).toEqual({ meals: "lunch,dinner", total: 4500 * 6 });
});

test("subscribe passes period, weekdays and count", async () => {
  await env.DB.prepare(`insert or replace into duration_packages (id, created_at, updated_at, organization_id, label, days, unit, day_sets, max_count)
    values ('dur_week', 0, 0, ?, 'Weekly', 1, 'weeks', '[["mon","tue","wed","thu","fri"]]', 4)`).bind(TEST_ORG).run();
  const id = await ready();
  expect(await place(id, { period: "dur_week", set: "mon,tue,wed,thu,fri", count: 2 })).toMatchObject({ ok: true });
  expect(await env.DB.prepare("select days, delivery_weekdays, total from orders").first()).toEqual({ days: 10, delivery_weekdays: '["mon","tue","wed","thu","fri"]', total: 9000 * 10 });
});

test("two taps make one waiting order", async () => {
  const id = await ready();
  const results = await Promise.all([place(id), place(id)]);
  expect(results.map((r) => (r.ok ? "ok" : r.code)).sort()).toEqual(["already_waiting", "ok"]);
  expect(await count("orders")).toBe(1);
  expect(await count("order_activity")).toBe(1);
});

test("a customer can place other orders while one waits, and the paid ones start on the same days", async () => {
  const id = await ready();
  const card = async (extra = {}) => (await placeOrder(db(), TEST_ORG, id, asha, { ...pick, payBy: "card", ...extra }, () => NOW, true)) as { ok: boolean; id: string };
  const first = await card();
  const second = await card({ meals: ["lunch", "dinner"] });
  expect([first.ok, second.ok]).toEqual([true, true]);
  await (await payByCard(first.id, "evt_one"))();
  await (await payByCard(second.id, "evt_two", 4500 * 6))();
  expect((await env.DB.prepare("select status from orders").all()).results).toEqual([{ status: "active" }, { status: "active" }]);
  expect(await count("deliveries")).toBe(12);
  // Paid and running, so the same order again is a new one.
  expect((await card()).ok).toBe(true);
});

test("no order without an address, with a length not on sale, or with cash on delivery not switched on", async () => {
  const invalid = { ok: false, code: "invalid" };
  expect(await place(await linked())).toEqual(invalid);
  const id = await ready();
  expect(await place(id, { period: "dur_none" })).toEqual(invalid);
  expect(await place(id, { set: "mon" })).toEqual(invalid);
  expect(await place(id, { count: 313 })).toEqual(invalid);
  await env.DB.prepare("delete from integrations_config").run();
  expect(await place(id)).toEqual(invalid);
  await setCod(db(), TEST_ORG, false);
  expect(await place(id)).toEqual(invalid);
  await setCod(db(), TEST_ORG, true);
  expect((await place(id)).ok).toBe(true);
});

test("approval books the days once, from the earliest still open", async () => {
  const id = await ready();
  const made = await place(id);
  if (!made.ok) throw new Error(made.code);
  // Approved a week after the day asked for.
  const late = createOrderService(db(), TEST_ORG, () => Date.parse("2026-12-21T06:00:00Z"));
  const results = await Promise.all([late.start(made.id, staff), late.start(made.id, staff)]);
  expect(results.filter((r) => r.ok)).toHaveLength(1);
  expect(await count("deliveries")).toBe(6);
  expect(await orderRow()).toMatchObject({ status: "active", total: 9000 * 6 });
  const first = await env.DB.prepare("select min(date) as d from deliveries").first<{ d: string }>();
  expect(first!.d > "2026-12-21").toBe(true);
  expect(await orderRow()).toMatchObject({ start_date: first!.d });
  expect(await late.start(made.id, staff)).toEqual({ ok: false, code: "not_found" });
});

async function payByCard(orderId: string, eventId = "evt_card", amountCents = 9000 * 6) {
  const link = await createPaymentService(db(), TEST_ORG, () => NOW).stripeLink(orderId, staff, async () => ({ sessionId: `cs_${eventId}`, url: "https://pay.test", expiresAt: NOW + 3_600_000 }));
  if (!link.ok) throw new Error(link.code);
  const event = { kind: "paid" as const, eventId, piId: `pi_${eventId}`, paymentRef: link.id!, amountCents, currency: "aed" };
  return () => settleStripe(db(), TEST_ORG, event, () => NOW);
}

test("a card payment in full starts the order once, with no approval", async () => {
  const id = await ready();
  const made = (await placeOrder(db(), TEST_ORG, id, asha, { ...pick, payBy: "card" }, () => NOW, true)) as { id: string };
  const settle = await payByCard(made.id, "evt_full");
  expect(await settle()).toBe("applied");
  expect(await settle()).toBe("duplicate");
  expect(await orderRow()).toMatchObject({ status: "active", payment_status: "paid", start_date: "2026-12-14" });
  expect(await count("deliveries")).toBe(6);
});

test("an order to be paid by card cannot be approved before it is paid in full; cash on delivery can", async () => {
  const id = await ready();
  const orders = createOrderService(db(), TEST_ORG, () => NOW);
  const made = (await placeOrder(db(), TEST_ORG, id, asha, { ...pick, payBy: "card" }, () => NOW, true)) as { id: string };
  expect((await myPlans(db(), TEST_ORG, id, () => NOW))[0]).toMatchObject({ payFirst: true });
  expect(await orders.start(made.id, staff)).toEqual({ ok: false, code: "awaits_payment" });
  await (await payByCard(made.id, "evt_some", 100))();
  expect(await orders.start(made.id, staff)).toEqual({ ok: false, code: "awaits_payment" });
  expect(await count("deliveries")).toBe(0);
  const cash = (await place(id)) as { id: string };
  expect((await myPlans(db(), TEST_ORG, id, () => NOW)).find((p) => p.id === cash.id)).toMatchObject({ payFirst: false });
  expect(await orders.start(cash.id, staff)).toMatchObject({ ok: true });
  expect(await count("deliveries")).toBe(6);
});

test("a part payment by card leaves the order waiting", async () => {
  const id = await ready();
  const made = (await place(id)) as { id: string };
  await (await payByCard(made.id, "evt_part", 100))();
  expect(await orderRow()).toMatchObject({ status: "pending", payment_status: "partial" });
  expect(await count("deliveries")).toBe(0);
});

test("a kitchen that approves card orders keeps a paid one waiting", async () => {
  const id = await ready();
  await setCardNeedsApproval(db(), TEST_ORG, true);
  const made = (await place(id)) as { id: string };
  await (await payByCard(made.id, "evt_wait"))();
  await setCardNeedsApproval(db(), TEST_ORG, false);
  expect(await orderRow()).toMatchObject({ status: "pending", payment_status: "paid" });
  expect(await count("deliveries")).toBe(0);
});

test("a waiting order can be cancelled", async () => {
  const id = await ready();
  const made = await place(id);
  if (!made.ok) throw new Error(made.code);
  expect(await createOrderService(db(), TEST_ORG, () => NOW).cancel(made.id, staff)).toEqual({ ok: true, id: made.id });
  expect(await orderRow()).toMatchObject({ status: "cancelled" });
});

test("a staff account gets no customer record, even one linked before the person joined the team", async () => {
  const join = () =>
    env.DB.batch([orgStmt(), env.DB.prepare("insert into members (id, organization_id, user_id, role, created_at) values ('mem_a', ?, ?, 'member', ?)").bind(TEST_ORG, asha.id, NOW)]);
  await join();
  expect(await linkCustomer(db(), TEST_ORG, asha)).toEqual({ ok: false, code: "staff" });
  expect(await count("customers")).toBe(0);

  await env.DB.prepare("delete from members").run();
  await linked();
  await join();
  expect(await linkCustomer(db(), TEST_ORG, asha)).toEqual({ ok: false, code: "staff" });
});

test("a customer's custom dates are counted on the server and charged by that count", async () => {
  await env.DB.prepare(`insert or replace into duration_packages (id, created_at, updated_at, organization_id, label, days, unit, day_sets, max_count)
    values ('dur_custom', 0, 0, ?, 'Custom', 6, 'custom', '[["mon","tue","wed","thu","fri"]]', 1)`).bind(TEST_ORG).run();
  const id = await ready();
  const range = { period: "dur_custom", set: "mon,tue,wed,thu,fri", count: 99, start: "2026-12-14" };
  expect(await place(id, { ...range, end: "2026-12-18" } as object)).toEqual({ ok: false, code: "invalid" });
  expect(await place(id, { ...range, end: "2026-12-21" } as object)).toMatchObject({ ok: true });
  expect(await env.DB.prepare("select days, start_date, total from orders").first()).toEqual({ days: 6, start_date: "2026-12-14", total: 9000 * 6 });
});
