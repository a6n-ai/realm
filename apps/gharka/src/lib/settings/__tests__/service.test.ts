import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, orgStmt, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { createOrderService } from "../../orders/service";
import { supportHoursSchema } from "../schemas";
import { createSettingsService } from "../service";

// Wednesday 2026-12-09, 14:00 in Dubai.
const NOW = Date.parse("2026-12-09T10:00:00Z");
const owner = actorOf("usr_o", "Olive", "owner");
const svc = () => createSettingsService(getDb(env), TEST_ORG, () => NOW);
const cutoffOf = async (date: string) =>
  (await env.DB.prepare("select cutoff_at from deliveries where date = ?").bind(date).first<{ cutoff_at: number }>())?.cutoff_at;

beforeAll(applyMigrations);

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare("delete from cutoff_changes"),
    env.DB.prepare("delete from holidays"),
    env.DB.prepare("delete from app_settings"),
    env.DB.prepare("delete from order_activity"),
    env.DB.prepare("delete from deliveries"),
    env.DB.prepare("delete from orders"),
    env.DB.prepare("delete from customers"),
    env.DB.prepare("delete from users"),
    env.DB.prepare("insert into users (id, name, email, status, created_at, updated_at) values ('usr_o', 'Olive', 'o@x.io', 'active', ?, ?)").bind(NOW, NOW),
    orgStmt(),
    env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name) values ('cus_a', ?, ?, ?, 'Asha')").bind(NOW, NOW, TEST_ORG),
    env.DB.prepare(`insert into orders (id, created_at, updated_at, organization_id, customer_id, plan_key, tier, days, start_date, price_per_day, total)
      values ('ord_a', ?, ?, ?, 'cus_a', 'balanced', 'M', 6, '2026-12-08', 9000, 54000)`).bind(NOW, NOW, TEST_ORG),
  ]);
  // A past delivery (its cutoff has gone), tomorrow's and one in a week, each frozen at 21:00 Dubai the evening before.
  const at = (iso: string) => Date.parse(`${iso}T17:00:00Z`);
  for (const [id, date, cutoff] of [["dlv_p", "2026-12-08", at("2026-12-07")], ["dlv_t", "2026-12-10", at("2026-12-09")], ["dlv_w", "2026-12-16", at("2026-12-15")]] as const) {
    await env.DB.prepare(`insert into deliveries (id, created_at, updated_at, organization_id, order_id, date, status, cutoff_at) values (?, ?, ?, ?, 'ord_a', ?, 'scheduled', ?)`)
      .bind(id, NOW, NOW, TEST_ORG, date, cutoff).run();
  }
});

test("before anyone saves, the rules are the defaults", async () => {
  expect(await svc().rules()).toEqual({ timeZone: "Asia/Dubai", deliveryDays: [1, 2, 3, 4, 5, 6], cutoffHour: 21, holidays: [], cutoffChanges: [] });
});

test("saving general settings replaces the defaults and updates the same row on a second save", async () => {
  await svc().saveGeneral({ timeZone: "Asia/Dubai", deliveryDays: [1, 2, 3, 4, 5], cutoffHour: 18 }, owner);
  await svc().saveGeneral({ timeZone: "Asia/Dubai", deliveryDays: [1, 2, 3, 4, 5], cutoffHour: 17 }, owner);
  expect(await svc().general()).toEqual({ timeZone: "Asia/Dubai", deliveryDays: [1, 2, 3, 4, 5], cutoffHour: 17 });
  expect((await env.DB.prepare("select count(*) as n from app_settings").first<{ n: number }>())?.n).toBe(1);
});

test("a new base hour moves open deliveries and leaves a delivery whose cutoff has passed alone", async () => {
  await svc().saveGeneral({ timeZone: "Asia/Dubai", deliveryDays: [1, 2, 3, 4, 5, 6], cutoffHour: 18 }, owner);
  expect(await cutoffOf("2026-12-16")).toBe(Date.parse("2026-12-15T14:00:00Z")); // 18:00 Dubai
  expect(await cutoffOf("2026-12-08")).toBe(Date.parse("2026-12-07T17:00:00Z")); // past: untouched
});

test("a dated cutoff change rebases only its range, and cancelling it puts the base hour back", async () => {
  const r = await svc().createCutoffChange({ fromDate: "2026-12-16", untilDate: "2026-12-16", hour: 12, notify: true }, owner);
  expect(r.ok).toBe(true);
  expect(await cutoffOf("2026-12-16")).toBe(Date.parse("2026-12-15T08:00:00Z")); // 12:00 Dubai
  expect(await cutoffOf("2026-12-10")).toBe(Date.parse("2026-12-09T17:00:00Z"));
  expect((await svc().listCutoffChanges()).map((c) => c.hour)).toEqual([12]);
  if (r.ok) expect((await svc().cancelCutoffChange(r.id, owner)).ok).toBe(true);
  expect(await cutoffOf("2026-12-16")).toBe(Date.parse("2026-12-15T17:00:00Z"));
  expect(await svc().listCutoffChanges()).toEqual([]);
});

test("a change cannot start in the past, end before it starts, or start on a day already closed", async () => {
  expect(await svc().createCutoffChange({ fromDate: "2026-12-08", hour: 12, notify: true }, owner)).toEqual({ ok: false, code: "past" });
  expect(await svc().createCutoffChange({ fromDate: "2026-12-17", untilDate: "2026-12-16", hour: 12, notify: true }, owner)).toEqual({ ok: false, code: "bad_range" });
  // Tomorrow's cutoff is 21:00 tonight; moving it to 12:00 is already behind us, so the first open day is the day after.
  expect(await svc().createCutoffChange({ fromDate: "2026-12-10", hour: 12, notify: true }, owner)).toEqual({ ok: false, code: "closed", open: "2026-12-11" });
});

test("holidays are listed by date, a repeated date is refused, and a holiday can be removed", async () => {
  const a = await svc().addHoliday({ date: "2026-12-25", name: "Christmas" }, owner);
  await svc().addHoliday({ date: "2026-12-02", name: "National Day" }, owner);
  expect(await svc().addHoliday({ date: "2026-12-25", name: "Again" }, owner)).toEqual({ ok: false, code: "duplicate" });
  expect((await svc().listHolidays()).map((h) => h.date)).toEqual(["2026-12-02", "2026-12-25"]);
  expect((await svc().rules()).holidays).toEqual(["2026-12-02", "2026-12-25"]);
  if (a.ok) expect((await svc().removeHoliday(a.id)).ok).toBe(true);
  expect(await svc().removeHoliday("hol_nope")).toEqual({ ok: false, code: "not_found" });
});

test("orders run on the saved rules: a make-up day skips a holiday and closes at the saved hour", async () => {
  await svc().saveGeneral({ timeZone: "Asia/Dubai", deliveryDays: [1, 2, 3, 4, 5], cutoffHour: 18 }, owner);
  await svc().addHoliday({ date: "2026-12-17", name: "Closed" }, owner);
  const res = await createOrderService(getDb(env), TEST_ORG, () => NOW).pauseDay("ord_a", "2026-12-10", owner);
  expect(res.ok).toBe(true);
  expect(await cutoffOf("2026-12-18")).toBe(Date.parse("2026-12-17T14:00:00Z"));
});

test("an hour already gone does not close tomorrow on the spot", async () => {
  // 14:00 in Dubai: a 12:00 base cutoff would have closed tomorrow two hours ago.
  await svc().saveGeneral({ timeZone: "Asia/Dubai", deliveryDays: [1, 2, 3, 4, 5, 6], cutoffHour: 12 }, owner);
  expect(await cutoffOf("2026-12-10")).toBe(Date.parse("2026-12-09T17:00:00Z"));
  expect(await cutoffOf("2026-12-16")).toBe(Date.parse("2026-12-15T08:00:00Z"));
});

test("VAT is off until saved, and saving it leaves the other settings alone", async () => {
  expect(await svc().vatBps()).toBe(0);
  await svc().saveGeneral({ timeZone: "Asia/Dubai", deliveryDays: [1, 2, 3], cutoffHour: 18 }, owner);
  await svc().saveVat(500, owner);
  expect(await svc().vatBps()).toBe(500);
  expect(await svc().general()).toEqual({ timeZone: "Asia/Dubai", deliveryDays: [1, 2, 3], cutoffHour: 18 });
});

test("saveSupportHours with no app_settings row creates one with the default rules, and reading returns the saved value", async () => {
  expect(await svc().supportHours()).toEqual({ days: [null, null, null, null, null, null, null], replyWithinHours: null });
  const hours = {
    days: [null, { open: "09:00", close: "18:00" }, { open: "09:00", close: "18:00" }, null, null, null, null],
    replyWithinHours: 2,
  };
  await svc().saveSupportHours(hours, owner);
  expect(await svc().supportHours()).toEqual(hours);
  expect(await svc().general()).toEqual({ timeZone: "Asia/Dubai", deliveryDays: [1, 2, 3, 4, 5, 6], cutoffHour: 21 });
  expect((await env.DB.prepare("select count(*) as n from app_settings").first<{ n: number }>())?.n).toBe(1);

  const updated = { days: [null, { open: "10:00", close: "16:00" }, null, null, null, null, null], replyWithinHours: null };
  await svc().saveSupportHours(updated, owner);
  expect(await svc().supportHours()).toEqual(updated);
  expect((await env.DB.prepare("select count(*) as n from app_settings").first<{ n: number }>())?.n).toBe(1);
});

test("supportHoursSchema enforces parseSupportHours rules", () => {
  const bad = { days: [null, { open: "18:00", close: "09:00" }, null, null, null, null, null], replyWithinHours: 2 };
  const parsed = supportHoursSchema.safeParse(bad);
  expect(parsed.success).toBe(false);
  if (!parsed.success) expect(parsed.error.issues[0]?.message).toContain("Mon: closing time must be after opening time");
});

test("kitchen days are the union of active periods' day sets", async () => {
  const add = (id: string, sets: string[][], active: number) =>
    env.DB.prepare("insert into duration_packages (id, created_at, updated_at, organization_id, label, day_sets, active) values (?, 0, 0, ?, ?, ?, ?)")
      .bind(id, TEST_ORG, id, JSON.stringify(sets), active);
  await env.DB.batch([
    env.DB.prepare("delete from duration_packages"),
    add("dur_a", [["mon", "wed"], ["fri"]], 1),
    add("dur_b", [["sun"]], 1),
    add("dur_off", [["tue"]], 0),
  ]);
  // The stored days stay for orders that carry no weekdays of their own.
  expect(await svc().rules()).toMatchObject({ deliveryDays: [0, 1, 3, 5], kitchenDays: [1, 2, 3, 4, 5, 6] });
  await env.DB.prepare("delete from duration_packages").run();
  expect((await svc().rules()).deliveryDays).toEqual([1, 2, 3, 4, 5, 6]);
});
