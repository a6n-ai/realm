import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, orgStmt, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { saveDiscountSchema } from "../schemas";
import { createDiscountService } from "../service";

const owner = actorOf("usr_o", "Olive", "owner");
const svc = () => createDiscountService(getDb(env), TEST_ORG);
const input = (over: object) => saveDiscountSchema.parse({ label: "x", percent: 10, ...over });

beforeAll(applyMigrations);

beforeEach(async () => {
  await env.DB.batch([env.DB.prepare("delete from discounts"), env.DB.prepare("delete from app_settings"), orgStmt()]);
});

test("each type keeps only what it needs", () => {
  expect(saveDiscountSchema.safeParse({ label: "a", kind: "duration", minDays: 26, percent: 10 }).success).toBe(false);
  expect(saveDiscountSchema.safeParse({ label: "a", kind: "delivery" }).success).toBe(false);
  expect(saveDiscountSchema.safeParse({ label: "a", kind: "meal_size", percent: 10, amountAed: 5 }).success).toBe(false);
  expect(saveDiscountSchema.safeParse({ label: "a", kind: "meal_size", amountAed: 5 }).success).toBe(true);
  expect(saveDiscountSchema.safeParse({ label: "a", kind: "delivery", percent: 5, startsOn: "2026-12-10", endsOn: "2026-12-01" }).success).toBe(false);
});

test("a rule applies only between its dates", async () => {
  await svc().save(input({ startsOn: "2026-12-10", endsOn: "2026-12-20" }), owner);
  expect(await svc().active("2026-12-09")).toEqual([]);
  expect(await svc().active("2026-12-20")).toHaveLength(1);
  expect(await svc().active("2026-12-21")).toEqual([]);
});

test("the same type and target cannot be active twice", async () => {
  await svc().save(input({}), owner);
  expect(await svc().save(input({ label: "y" }), owner)).toEqual({ ok: false, code: "duplicate" });
  expect((await svc().save(input({ label: "z", kind: "meal_size" }), owner)).ok).toBe(true);
});

test("the cap is saved and cleared", async () => {
  expect(await svc().cap()).toBeNull();
  await svc().saveCap({ maxPercent: 20 }, owner);
  expect(await svc().cap()).toBe(2000);
  await svc().saveCap({ maxPercent: null }, owner);
  expect(await svc().cap()).toBeNull();
});

test("a finished offer does not block the next one", async () => {
  await svc().save(input({ startsOn: "2026-01-01", endsOn: "2026-01-31" }), owner);
  expect((await svc().save(input({ label: "next", startsOn: "2026-02-01" }), owner)).ok).toBe(true);
  expect(await svc().save(input({ label: "clash", startsOn: "2026-03-01", endsOn: "2026-03-31" }), owner)).toEqual({ ok: false, code: "duplicate" });
});

test("a target must be this kitchen's", async () => {
  expect(await svc().save(input({ kind: "delivery", targetId: "dur_nope" }), owner)).toEqual({ ok: false, code: "not_found" });
  expect(await svc().save(input({ kind: "meal_size", targetId: "msz_nope" }), owner)).toEqual({ ok: false, code: "not_found" });
});

test("an order period discount targets this kitchen's period", async () => {
  const add = (id: string, org: string) =>
    env.DB.prepare("insert into duration_packages (id, created_at, updated_at, organization_id, label) values (?, 0, 0, ?, ?)").bind(id, org, id);
  await env.DB.batch([
    env.DB.prepare("delete from duration_packages"),
    env.DB.prepare("insert or ignore into organizations (id, name, slug, created_at) values ('org_other', 'Other', 'other', 0)"),
    add("dur_mine", TEST_ORG),
    add("dur_theirs", "org_other"),
  ]);
  const target = (targetId: string) => svc().save(input({ kind: "delivery", targetId }), owner);
  expect(await target("dur_theirs")).toEqual({ ok: false, code: "not_found" });
  expect((await target("dur_mine")).ok).toBe(true);
});

test("a row of the retired plan length type applies nowhere and is not listed", async () => {
  await env.DB.prepare("insert into discounts (id, created_at, updated_at, organization_id, label, kind, min_days, pct) values ('dsc_old', 0, 0, ?, 'Month', 'duration', 26, 1000)").bind(TEST_ORG).run();
  expect(await svc().active("2026-12-09")).toEqual([]);
  expect(await svc().list()).toEqual([]);
});
