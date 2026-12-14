import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, ALL_MEALS, mealSizeStmts, TEST_ORG, days as bought } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { createSettingsService } from "../../settings/service";
import { changeMyDay, myDeliveries } from "../../subscribe/customer";
import { overPauseLimit, type PauseLimits } from "../pause-limits";
import { createOrderService } from "../service";

const NONE: PauseLimits = { maxPauses: null, maxPauseDays: null, maxPauseStretch: null };
// One letter per delivery day: s scheduled, p paused by someone, h closed by the kitchen.
const days = (row: string) => [...row].map((ch, i) => ({ id: String(i), status: ch === "s" ? "scheduled" : "paused", holidayId: ch === "h" ? "hol" : null }));
const over = (row: string, target: number, limits: Partial<PauseLimits>) => overPauseLimit(days(row), String(target), { ...NONE, ...limits });

test("no limits, nothing is refused", () => {
  expect(over("ppspps", 5, {})).toBe(false);
});

test("separate runs are counted, and extending or joining one is not a new pause", () => {
  expect(over("psss", 2, { maxPauses: 1 })).toBe(true);
  expect(over("psss", 1, { maxPauses: 1 })).toBe(false);
  // Staff made two already: joining them is allowed, a third is not.
  expect(over("pspss", 1, { maxPauses: 1 })).toBe(false);
  expect(over("pspss", 4, { maxPauses: 1 })).toBe(true);
});

test("paused days and the longest stretch", () => {
  expect(over("ppss", 3, { maxPauseDays: 2 })).toBe(true);
  expect(over("psss", 3, { maxPauseDays: 2 })).toBe(false);
  expect(over("psps", 1, { maxPauseStretch: 2 })).toBe(true);
  expect(over("ppsss", 3, { maxPauseStretch: 2 })).toBe(false);
  // A longer run elsewhere (staff made it) does not stop a short new one.
  expect(over("pppss", 4, { maxPauseStretch: 2 })).toBe(false);
});

test("a kitchen closure neither counts nor breaks a run", () => {
  expect(over("shss", 3, { maxPauses: 1, maxPauseDays: 1 })).toBe(false);
  expect(over("phss", 2, { maxPauses: 1 })).toBe(false);
  expect(over("phss", 2, { maxPauseStretch: 1 })).toBe(true);
});

// Tue 8 Dec 2026, 10:00 in Dubai. Six days from Wed 9: 9, 10, 11, 12, 14, 15.
const NOW = Date.parse("2026-12-08T06:00:00Z");
const owner = actorOf("usr_o", "Olive", "owner");
const asha = { id: "usr_o", name: "Asha", email: "a@x.io", emailVerified: true };
const svc = () => createOrderService(getDb(env), TEST_ORG, () => NOW);
const limit = (input: Partial<PauseLimits>) => createSettingsService(getDb(env), TEST_ORG, () => NOW).savePauseLimits({ ...NONE, ...input }, owner);
let orderId: string;
const mine = (date: string) => changeMyDay(getDb(env), TEST_ORG, "cus_a", asha, { orderId, date, action: "pause" }, () => NOW);
const paused = async () => (await env.DB.prepare("select date from deliveries where order_id = ? and status = 'paused' order by date").bind(orderId).all<{ date: string }>()).results.map((r) => r.date);

beforeAll(applyMigrations);

beforeEach(async () => {
  await env.DB.batch([
    ...mealSizeStmts(NOW),
    env.DB.prepare("delete from app_settings"),
    env.DB.prepare("delete from customers"),
    env.DB.prepare("delete from users"),
    env.DB.prepare("insert into users (id, name, email, status, created_at, updated_at) values ('usr_o', 'Olive', 'o@x.io', 'active', ?, ?)").bind(NOW, NOW),
    env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name, phone) values ('cus_a', ?, ?, ?, 'Asha', '0501234567')").bind(NOW, NOW, TEST_ORG),
  ]);
  const made = await svc().create({ customerId: "cus_a", mealSizeId: "msz_full", meals: ALL_MEALS, ...bought(6), startDate: "2026-12-09" }, owner);
  if (!made.ok) throw new Error(made.code);
  orderId = made.id;
});

test("a customer is refused past a limit; staff are not", async () => {
  await limit({ maxPauses: 1 });
  expect((await mine("2026-12-09")).ok).toBe(true);
  expect(await mine("2026-12-11")).toEqual({ ok: false, code: "pause_limit" });
  expect((await mine("2026-12-10")).ok).toBe(true);
  expect((await svc().pauseDay(orderId, "2026-12-14", owner)).ok).toBe(true);
  expect(await paused()).toEqual(["2026-12-09", "2026-12-10", "2026-12-14"]);
});

test("two requests at once cannot pass a limit together", async () => {
  await limit({ maxPauseDays: 1 });
  const both = await Promise.all([mine("2026-12-09"), mine("2026-12-11")]);
  expect(both.filter((r) => r.ok)).toHaveLength(1);
  expect(both.find((r) => !r.ok)).toEqual({ ok: false, code: "pause_limit" });
  expect(await paused()).toHaveLength(1);
});

test("two requests at once that both fit are both taken", async () => {
  await limit({ maxPauseDays: 2 });
  const both = await Promise.all([mine("2026-12-09"), mine("2026-12-11")]);
  expect(both.map((r) => r.ok)).toEqual([true, true]);
  expect(await paused()).toHaveLength(2);
});

test("limits can be saved before any other setting, and cleared again", async () => {
  const settings = createSettingsService(getDb(env), TEST_ORG, () => NOW);
  await limit({ maxPauses: 2, maxPauseStretch: 5 });
  expect(await settings.pauseLimits()).toEqual({ maxPauses: 2, maxPauseDays: null, maxPauseStretch: 5 });
  expect((await settings.general()).cutoffHour).toBeTypeOf("number");
  await limit({});
  expect(await settings.pauseLimits()).toEqual(NONE);
});

test("a customer cannot resume the middle of a run into more pauses than allowed", async () => {
  await limit({ maxPauses: 1 });
  for (const date of ["2026-12-10", "2026-12-11", "2026-12-12"]) expect((await mine(date)).ok).toBe(true);
  const resume = (date: string) => changeMyDay(getDb(env), TEST_ORG, "cus_a", asha, { orderId, date, action: "resume" }, () => NOW);
  expect(await resume("2026-12-11")).toEqual({ ok: false, code: "pause_limit" });
  expect((await resume("2026-12-12")).ok).toBe(true);
  expect(await paused()).toEqual(["2026-12-10", "2026-12-11"]);
  // Staff are not limited.
  await svc().pauseDay(orderId, "2026-12-12", owner);
  expect((await svc().resumeDay(orderId, "2026-12-11", owner)).ok).toBe(true);
});

test("moving a paused day is one step: a limit lowered since it was paused does not leave it resumed", async () => {
  for (const date of ["2026-12-10", "2026-12-11"]) expect((await mine(date)).ok).toBe(true);
  await limit({ maxPauseDays: 1 });
  const moved = await changeMyDay(getDb(env), TEST_ORG, "cus_a", asha, { orderId, date: "2026-12-10", action: "move", to: "2026-12-22" }, () => NOW);
  expect(moved).toEqual({ ok: true, id: orderId });
  expect(await paused()).toEqual(["2026-12-10", "2026-12-11"]);
  const made = await env.DB.prepare("select m.date, m.status from deliveries m join deliveries d on d.id = m.makeup_for where d.order_id = ? and d.date = '2026-12-10'").bind(orderId).all();
  expect(made.results).toEqual([{ date: "2026-12-22", status: "scheduled" }]);
});

test("a double tap on move ends with one add-back day", async () => {
  expect((await mine("2026-12-10")).ok).toBe(true);
  const move = () => changeMyDay(getDb(env), TEST_ORG, "cus_a", asha, { orderId, date: "2026-12-10", action: "move", to: "2026-12-22" }, () => NOW);
  const results = await Promise.all([move(), move()]);
  expect(results.some((r) => r.ok)).toBe(true);
  const made = await env.DB.prepare("select m.date from deliveries m join deliveries d on d.id = m.makeup_for where d.order_id = ? and d.date = '2026-12-10'").bind(orderId).all();
  expect(made.results).toEqual([{ date: "2026-12-22" }]);
});

test("moving one paused day again cannot creep past 30 days after the plan's other days", async () => {
  expect((await mine("2026-12-10")).ok).toBe(true);
  const move = (to: string) => changeMyDay(getDb(env), TEST_ORG, "cus_a", asha, { orderId, date: "2026-12-10", action: "move", to }, () => NOW);
  expect((await move("2027-01-13")).ok).toBe(true);
  expect(await move("2027-02-10")).toEqual({ ok: false, code: "bad_day" });
});

test("a paused day's move list offers only dates the move accepts", async () => {
  expect((await mine("2026-12-10")).ok).toBe(true);
  await changeMyDay(getDb(env), TEST_ORG, "cus_a", asha, { orderId, date: "2026-12-10", action: "move", to: "2027-01-13" }, () => NOW);
  const detail = (await myDeliveries(getDb(env), TEST_ORG, "cus_a", orderId, () => NOW))!;
  const day = detail.deliveries.find((d) => d.date === "2026-12-10")!;
  expect(detail.moveTo).toContain("2027-02-10");
  expect(day.moveTo).not.toContain("2027-02-10");
  expect(day.moveTo).toContain("2027-01-13");
});
