import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, orgStmt, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { savePeriodSchema, type SavePeriodInput } from "../schemas";
import { createOrderPeriodsService } from "../service";

const owner = actorOf("usr_o", "Olive", "owner");
const svc = () => createOrderPeriodsService(getDb(env), TEST_ORG);
const added = async (res: Promise<{ ok: boolean; id?: string }>) => (await res).id as string;
const period = (over: Partial<SavePeriodInput> = {}): SavePeriodInput => ({
  label: "Weekly", days: 1, unit: "weeks", daySets: [["mon", "tue", "wed", "thu", "fri"]], maxCount: 4, ...over,
});
const names = async () => (await svc().list()).map((p) => p.label);

beforeAll(applyMigrations);

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare("delete from duration_packages"),
    env.DB.prepare("delete from audit_log"),
    orgStmt(),
    env.DB.prepare("insert or ignore into users (id, name, email, status, created_at, updated_at) values ('usr_o', 'Olive', 'o@x.io', 'active', 0, 0)"),
  ]);
});

test("a saved period reads back, goes last, and is audited", async () => {
  await svc().save(period(), owner);
  const id = await added(svc().save(period({ label: "Monthly", days: 4, maxCount: 6 }), owner));
  expect(await names()).toEqual(["Weekly", "Monthly"]);
  expect((await svc().list())[1]).toEqual({
    id, label: "Monthly", days: 4, unit: "weeks", daySets: [["mon", "tue", "wed", "thu", "fri"]], maxCount: 6, sortOrder: 1, active: true,
    maxPauses: null, maxPauseDaysTotal: null, maxPauseStretchDays: null,
  });
  expect((await env.DB.prepare("select count(*) n from audit_log where target = ?").bind(id).first<{ n: number }>())?.n).toBe(1);
});

test("save refuses a second period with the same name, in any case", async () => {
  const id = await added(svc().save(period(), owner));
  expect(await svc().save(period({ label: "weekly", days: 2 }), owner)).toEqual({ ok: false, code: "duplicate" });
  expect(await svc().save(period({ id, label: "WEEKLY" }), owner)).toEqual({ ok: true, id });
});

test("two periods of the same length can both be saved", async () => {
  expect((await svc().save(period(), owner)).ok).toBe(true);
  expect((await svc().save(period({ label: "Office week" }), owner)).ok).toBe(true);
});

test("day sets are stored sorted and deduplicated", async () => {
  await svc().save(period({ daySets: [["sun", "mon", "mon"], ["mon", "sun"], ["fri"]] }), owner);
  expect((await svc().list())[0].daySets).toEqual([["mon", "sun"], ["fri"]]);
});

test("list leaves out periods with no day sets", async () => {
  const id = await added(svc().save(period(), owner));
  await env.DB.prepare("update duration_packages set day_sets = '[]' where id = ?").bind(id).run();
  expect(await svc().list()).toEqual([]);
});

test("move swaps sort order with the neighbour and is a no-op at the ends", async () => {
  const a = await added(svc().save(period({ label: "A" }), owner));
  await svc().save(period({ label: "B" }), owner);
  const c = await added(svc().save(period({ label: "C" }), owner));
  await svc().move({ id: c, direction: "up" }, owner);
  expect(await names()).toEqual(["A", "C", "B"]);
  await svc().move({ id: a, direction: "down" }, owner);
  expect(await names()).toEqual(["C", "A", "B"]);
  expect(await svc().move({ id: c, direction: "up" }, owner)).toEqual({ ok: true, id: c });
  expect(await names()).toEqual(["C", "A", "B"]);
  // Rows that tie, as everything did before sort order existed, still move.
  await env.DB.prepare("update duration_packages set sort_order = 0").run();
  await svc().move({ id: c, direction: "up" }, owner);
  expect(await names()).toEqual(["A", "C", "B"]);
});

test("a period can be switched off, and an unknown one says not found", async () => {
  const id = await added(svc().save(period(), owner));
  expect(await svc().setActive({ id, active: false }, owner)).toEqual({ ok: true, id });
  expect((await svc().list())[0].active).toBe(false);
  const missing = { ok: false, code: "not_found" };
  expect(await svc().save(period({ id: "dur_none", label: "X" }), owner)).toEqual(missing);
  expect(await svc().setActive({ id: "dur_none", active: false }, owner)).toEqual(missing);
  expect(await svc().move({ id: "dur_none", direction: "up" }, owner)).toEqual(missing);
});

test("the form refuses an empty name, no day set and an empty day set", () => {
  expect(savePeriodSchema.safeParse(period()).success).toBe(true);
  for (const bad of [{ label: " " }, { daySets: [] }, { daySets: [[]] }, { days: 53 }, { maxCount: 13 }]) {
    expect(savePeriodSchema.safeParse(period(bad)).success, JSON.stringify(bad)).toBe(false);
  }
});

test("the form refuses a period a customer could stretch past 312 delivery days", () => {
  const six = [["mon", "tue", "wed", "thu", "fri", "sat"]] as SavePeriodInput["daySets"];
  const seven = [[...six[0], "sun"]] as SavePeriodInput["daySets"];
  const ok = (over: Partial<SavePeriodInput>) => savePeriodSchema.safeParse(period({ maxCount: 1, days: 52, ...over })).success;
  expect(ok({ unit: "weeks", daySets: six })).toBe(true);
  expect(ok({ unit: "weeks", daySets: seven })).toBe(false);
  expect(ok({ unit: "days", daySets: seven, maxCount: 6 })).toBe(true);
  expect(ok({ unit: "days", daySets: seven, maxCount: 7 })).toBe(false);
});

test("a name clash only the unique index sees is still a duplicate", async () => {
  await svc().save(period({ label: "Été" }), owner);
  expect(await svc().save(period({ label: "Été" }), owner)).toEqual({ ok: false, code: "duplicate" });
});

test("there is one custom period at most, and it is taken once", async () => {
  const custom = period({ label: "Custom", unit: "custom", days: 6, maxCount: 8 });
  const id = await added(svc().save(custom, owner));
  expect((await svc().list())[0]).toMatchObject({ unit: "custom", days: 6, maxCount: 1 });
  expect(await svc().save({ ...custom, label: "Your dates" }, owner)).toEqual({ ok: false, code: "one_custom" });
  const weekly = await added(svc().save(period(), owner));
  expect(await svc().save({ ...period(), id: weekly, unit: "custom", days: 6 }, owner)).toEqual({ ok: false, code: "one_custom" });
  expect(await svc().save({ ...custom, id, days: 90 }, owner)).toEqual({ ok: true, id });
  expect((await svc().list()).map((p) => p.unit)).toEqual(["custom", "weeks"]);
});

test("only custom dates may ask for more than 52 as the length", () => {
  const ok = (over: object) => savePeriodSchema.safeParse(period(over)).success;
  expect(ok({ unit: "custom", days: 312, maxCount: 12 })).toBe(true);
  expect(ok({ unit: "custom", days: 313 })).toBe(false);
  expect(ok({ unit: "weeks", days: 53, maxCount: 1 })).toBe(false);
});
