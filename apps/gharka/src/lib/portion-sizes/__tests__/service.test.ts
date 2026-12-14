import { env } from "cloudflare:test";
import { beforeAll, beforeEach, describe, expect, test } from "vitest";
import { actorOf, insertOrg, mealSizeStmts, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { createPortionSizeService } from "../service";

const svc = (org = TEST_ORG) => createPortionSizeService(getDb(env), org);
const owner = actorOf("usr_o", "Olive", "owner");
const input = { name: "Small", scale: 0.85, sortOrder: 0, active: true };
const run = (sql: string, ...args: unknown[]) => env.DB.prepare(sql).bind(...args).run();
const make = async (name = "Small") => {
  expect(await svc().create({ ...input, name }, owner)).toEqual({ ok: true });
  return (await svc().list()).find((s) => s.name === name)!;
};
const mealSize = (tier: string, active: number) =>
  run(`insert into meal_sizes (id, created_at, updated_at, organization_id, key, name, plan_id, tier, kcal_min, kcal_max, base_price, active)
    values ('msz_small', 0, 0, ?, 'balanced-small', 'Balanced Small', 'pln_b', ?, 0, 0, 7000, ?)`, TEST_ORG, tier, active);

beforeAll(applyMigrations);

beforeEach(async () => {
  await env.DB.batch([
    ...mealSizeStmts(0),
    ...["plan_sizes", "portion_sizes", "audit_log"].map((name) => env.DB.prepare(`delete from ${name}`)),
    env.DB.prepare("insert or ignore into users (id, name, email, status, created_at, updated_at) values ('usr_o', 'Olive', 'o@x.io', 'active', 1, 1)"),
    env.DB.prepare("insert or ignore into customers (id, created_at, updated_at, organization_id, name) values ('cus_p', 0, 0, ?, 'Asha')").bind(TEST_ORG),
  ]);
});

test("a new size gets a slug key that never changes", async () => {
  expect(await svc().create({ ...input, name: "Extra Large", scale: 1.3 }, owner)).toEqual({ ok: true });
  const [made] = await svc().list();
  expect(made).toEqual({ id: made.id, key: "extra_large", name: "Extra Large", scale: 130, sortOrder: 0, active: true });
  expect(await svc().update({ id: made.id, name: "XL", scale: 1.3, sortOrder: 1, active: true }, owner)).toEqual({ ok: true });
  expect(await svc().list()).toEqual([{ ...made, name: "XL", sortOrder: 1 }]);
  const audits = await env.DB.prepare("select action from audit_log order by rowid").all<{ action: string }>();
  expect(audits.results.map((r) => r.action)).toEqual(["portion_size.create", "portion_size.update"]);
});

test("switching a size off is refused while an active meal size uses it, naming it", async () => {
  const size = await make();
  await mealSize(size.key, 1);
  const off = { ...input, id: size.id, name: "Renamed", active: false };
  expect(await svc().update(off, owner)).toEqual({ ok: false, code: "in_use", message: "Used by Balanced Small. Switch those meal sizes off first." });
  expect(await svc().list()).toEqual([size]);
  expect(await env.DB.prepare("select count(*) as n from audit_log where action = 'portion_size.update'").first()).toEqual({ n: 0 });
  await run("update meal_sizes set active = 0 where id = 'msz_small'");
  expect(await svc().update(off, owner)).toEqual({ ok: true });
});

const uses: [string, (key: string) => Promise<unknown>][] = [
  ["a plan", (key) => run("insert into plan_sizes (id, created_at, updated_at, organization_id, plan_id, size_key, kcal) values ('pls_1', 0, 0, ?, 'pln_b', ?, 1800)", TEST_ORG, key)],
  ["a switched-off meal size", (key) => mealSize(key, 0)],
  ["an order", (key) => run(`insert into orders (id, created_at, updated_at, organization_id, customer_id, plan_key, tier, days, start_date, price_per_day, total)
    values ('ord_p', 0, 0, ?, 'cus_p', 'balanced', ?, 6, '2026-12-08', 9000, 54000)`, TEST_ORG, key)],
  ["an inquiry", (key) => run("insert into inquiries (id, created_at, updated_at, organization_id, tier_interest) values ('inq_p', 0, 0, ?, ?)", TEST_ORG, key)],
];

describe("delete is refused while anything uses the key", () => {
  test.each(uses)("%s uses the key", async (_, use) => {
    const size = await make();
    await use(size.key);
    expect(await svc().remove(size.id, owner)).toMatchObject({ ok: false, code: "in_use" });
    expect(await svc().list()).toEqual([size]);
  });

  test("an unused size is deleted and audited", async () => {
    const size = await make();
    expect(await svc().remove(size.id, owner)).toEqual({ ok: true });
    expect(await svc().list()).toEqual([]);
    expect(await env.DB.prepare("select count(*) as n from audit_log where action = 'portion_size.delete'").first()).toEqual({ n: 1 });
  });
});

test("sizes stay in their own kitchen", async () => {
  const size = await make();
  const other = await insertOrg();
  expect(await svc(other).list()).toEqual([]);
  expect(await svc(other).update({ ...input, id: size.id, active: false }, owner)).toEqual({ ok: false, code: "not_found" });
  expect(await svc(other).remove(size.id, owner)).toEqual({ ok: false, code: "not_found" });
  expect(await svc().list()).toEqual([size]);
});
