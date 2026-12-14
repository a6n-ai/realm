import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, orgStmt, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { createCustomerSchema } from "../schemas";
import { createCustomerService } from "../service";

const NOW = Date.now();
const owner = actorOf("usr_o", "Olive", "owner");
const svc = (org = TEST_ORG) => createCustomerService(getDb(env), org);
const home = { label: "Home", building: "Villa 12", area: "Al Barsha", emirate: "Dubai" as const };

beforeAll(applyMigrations);

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare("delete from audit_log"),
    env.DB.prepare("delete from customer_addresses"),
    env.DB.prepare("delete from customers"),
    env.DB.prepare("delete from members"),
    env.DB.prepare("delete from users"),
    env.DB.prepare("insert into users (id, name, email, status, created_at, updated_at) values ('usr_o', 'Olive', 'o@x.io', 'active', ?, ?)").bind(NOW, NOW),
    orgStmt(),
    env.DB.prepare("insert or ignore into organizations (id, name, slug, created_at) values ('org_c2', 'C2', 'c2', ?)").bind(NOW),
  ]);
});

test("a customer needs an email or a phone", () => {
  expect(createCustomerSchema.safeParse({ name: "Asha" }).success).toBe(false);
  expect(createCustomerSchema.safeParse({ name: "Asha", phone: "0501234567" }).success).toBe(true);
});

test("create stores the first address as default and audits", async () => {
  const res = await svc().create({ name: "Asha", phone: "050 123 4567", address: home }, owner);
  expect(res.ok).toBe(true);
  const c = await svc().get(res.ok ? res.id : "");
  expect(c?.phone).toBe("+971501234567");
  expect(c?.area).toBe("Al Barsha");
  expect(c?.addresses.map((a) => a.isDefault)).toEqual([true]);
  const { results } = await env.DB.prepare("select action from audit_log").all();
  expect(results).toEqual([{ action: "customer.create" }]);
});

test("the same phone is one customer per kitchen, not across kitchens", async () => {
  await svc().create({ name: "Asha", phone: "0501234567" }, owner);
  expect(await svc().create({ name: "Asha again", phone: "050-123-4567" }, owner)).toEqual({ ok: false, code: "duplicate" });
  expect((await svc("org_c2").create({ name: "Asha", phone: "0501234567" }, owner)).ok).toBe(true);
});

test("a phone that is not a phone is refused", async () => {
  expect(await svc().create({ name: "Asha", phone: "call me" }, owner)).toEqual({ ok: false, code: "invalid" });
});

test("list searches, pages, and never shows another kitchen's customers", async () => {
  for (const n of ["Asha", "Bilal", "Chitra"]) await svc().create({ name: n, email: `${n.toLowerCase()}@x.io` }, owner);
  await svc("org_c2").create({ name: "Ashwin", email: "ash@x.io" }, owner);
  expect((await svc().list({ q: "ash", sort: "name", page: 1 })).rows.map((r) => r.name)).toEqual(["Asha"]);
  expect((await svc().list({ sort: "name", page: 1 })).rows.map((r) => r.name)).toEqual(["Asha", "Bilal", "Chitra"]);
  expect((await svc().stats(Date.now())).total).toBe(3);
});

test("a new default address replaces the old default", async () => {
  const res = await svc().create({ name: "Asha", phone: "0501234567", address: home }, owner);
  const id = res.ok ? res.id : "";
  await svc().addAddress({ ...home, label: "Work", building: "Tower 2", area: "JLT", customerId: id, isDefault: true }, owner);
  const c = await svc().get(id);
  expect(c?.addresses.map((a) => [a.label, a.isDefault])).toEqual([["Work", true], ["Home", false]]);
  expect(c?.area).toBe("JLT");
});

test("update and address writes stay inside the kitchen", async () => {
  const res = await svc().create({ name: "Asha", phone: "0501234567" }, owner);
  const id = res.ok ? res.id : "";
  expect(await svc("org_c2").update({ id, name: "X", phone: "0500000000" }, owner)).toEqual({ ok: false, code: "not_found" });
  expect(await svc("org_c2").addAddress({ ...home, customerId: id, isDefault: false }, owner)).toEqual({ ok: false, code: "not_found" });
  expect(await svc().update({ id, name: "Asha K", phone: "0501234567" }, owner)).toEqual({ ok: true, id });
});

test("filters narrow rows and pages, a page past the end shows the last, and other kitchens are not counted", async () => {
  const seed = (org: string, prefix: string, count: number) =>
    env.DB.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${count})
      INSERT INTO customers (id, created_at, updated_at, organization_id, name) SELECT '${prefix}' || i, i, i, '${org}', 'N' || i FROM n`);
  await env.DB.batch([
    seed(TEST_ORG, "cus_own", 26),
    seed("org_c2", "cus_other", 30),
    env.DB.prepare("update customers set user_id = 'usr_o' where id = 'cus_own1'"),
    env.DB.prepare(`insert into customer_addresses (id, created_at, updated_at, organization_id, customer_id, building, area, emirate, is_default)
      values ('cad_1', 1, 1, ?, 'cus_own2', 'Villa 1', 'Al Majaz', 'Sharjah', 1)`).bind(TEST_ORG),
  ]);
  const list = (over: Partial<Parameters<ReturnType<typeof svc>["list"]>[0]> = {}) => svc().list({ sort: "newest", page: 1, ...over });
  expect(await list({ page: 9 })).toMatchObject({ page: 2, pages: 2, rows: [{ id: "cus_own1" }] });
  expect(await list({ app: "yes", page: 9 })).toMatchObject({ page: 1, pages: 1, rows: [{ id: "cus_own1" }] });
  expect((await list({ app: "no" })).pages).toBe(1);
  expect(await list({ emirate: "Sharjah" })).toMatchObject({ pages: 1, rows: [{ id: "cus_own2" }] });
});

test("a staff email cannot become a customer, on create or by changing an email", async () => {
  await env.DB.prepare("insert into members (id, organization_id, user_id, role, created_at) values ('mem_o', ?, 'usr_o', 'owner', ?)").bind(TEST_ORG, NOW).run();
  expect(await svc().create({ name: "Olive", email: "O@X.io" }, owner)).toEqual({ ok: false, code: "staff_email" });

  const made = await svc().create({ name: "Asha", email: "asha@x.io" }, owner);
  const id = made.ok ? made.id : "";
  expect(await svc().update({ id, name: "Asha", email: "o@x.io" }, owner)).toEqual({ ok: false, code: "staff_email" });

  // A record that already carries a staff email stays editable.
  await env.DB.prepare("update customers set email = 'o@x.io' where id = ?").bind(id).run();
  expect(await svc().update({ id, name: "Asha R", email: "o@x.io" }, owner)).toEqual({ ok: true, id });
});
