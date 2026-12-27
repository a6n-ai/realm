import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { mealSizeStmts, TEST_ORG } from "../../../../../test/helpers";
import { applyMigrations } from "../../../../../test/migrate";
import { getDb } from "../../../../db/client";
import { linkCustomer } from "../../customer";
import { logMail } from "../marketing";
import { listAddresses, MAX_ADDRESSES, removeAddress, saveAddress, saveProfile, setDefaultAddress } from "../service";

const NOW = Date.parse("2026-12-08T06:00:00Z");
const db = () => getDb(env);
const asha = { id: "usr_a", email: "asha@x.io", name: "Asha", emailVerified: true };
const bela = { id: "usr_b", email: "bela@x.io", name: "Bela", emailVerified: true };
const address = (building: string) => ({ label: "Home", building, area: "Al Barsha", emirate: "Dubai" as const });
const linked = async (u: typeof asha) => {
  const r = await linkCustomer(db(), TEST_ORG, u);
  if (!r.ok) throw new Error(r.code);
  return r.customerId;
};
const add = (customerId: string, building: string, isDefault = false) => saveAddress(db(), TEST_ORG, customerId, asha.id, { address: address(building), isDefault });
const book = async (customerId: string) => (await listAddresses(db(), TEST_ORG, customerId)).map((a) => [a.building, a.isDefault]);
const idOf = async (customerId: string, building: string) => (await listAddresses(db(), TEST_ORG, customerId)).find((a) => a.building === building)!.id;

beforeAll(applyMigrations);
beforeEach(async () => {
  await env.DB.batch([
    ...mealSizeStmts(NOW),
    env.DB.prepare("delete from orders"),
    env.DB.prepare("delete from customer_addresses"),
    env.DB.prepare("delete from customers"),
    env.DB.prepare("delete from audit_log"),
    env.DB.prepare("delete from users"),
    ...[asha, bela].map((u) =>
      env.DB.prepare("insert into users (id, name, email, email_verified, status, created_at, updated_at) values (?, ?, ?, 1, 'active', ?, ?)").bind(u.id, u.name, u.email, NOW, NOW),
    ),
  ]);
});

test("the first address is the default, and a later one takes over only when asked", async () => {
  const me = await linked(asha);
  await add(me, "One");
  await add(me, "Two");
  expect(await book(me)).toEqual([["One", true], ["Two", false]]);
  await add(me, "Three", true);
  expect(await book(me)).toEqual([["Three", true], ["One", false], ["Two", false]]);
  await setDefaultAddress(db(), TEST_ORG, me, asha.id, await idOf(me, "Two"));
  expect((await book(me))[0]).toEqual(["Two", true]);
});

test("another customer, or another organization, cannot touch an address", async () => {
  const me = await linked(asha);
  const other = await linked(bela);
  await add(me, "One");
  await add(me, "Two");
  const id = await idOf(me, "Two");
  const before = await book(me);
  for (const [org, customer] of [[TEST_ORG, other], ["org_else", me]] as const) {
    const no = { ok: false, code: "not_found" };
    expect(await saveAddress(db(), org, customer, bela.id, { id, address: address("Taken"), isDefault: true })).toEqual(no);
    expect(await setDefaultAddress(db(), org, customer, bela.id, id)).toEqual(no);
    expect(await removeAddress(db(), org, customer, bela.id, id)).toEqual(no);
    expect(await listAddresses(db(), org, customer)).toEqual([]);
  }
  expect(await book(me)).toEqual(before);
});

test("editing keeps the default unless asked, and clears what was emptied", async () => {
  const me = await linked(asha);
  await saveAddress(db(), TEST_ORG, me, asha.id, { address: { ...address("One"), street: "Road" }, isDefault: false });
  await saveAddress(db(), TEST_ORG, me, asha.id, { id: await idOf(me, "One"), address: address("Edited"), isDefault: false });
  expect(await listAddresses(db(), TEST_ORG, me)).toMatchObject([{ building: "Edited", isDefault: true, street: undefined }]);
});

test("deleting the default promotes another and keeps the order's address text", async () => {
  const me = await linked(asha);
  await add(me, "One");
  await add(me, "Two");
  const id = await idOf(me, "One");
  await env.DB.prepare(
    "insert into orders (id, created_at, updated_at, organization_id, customer_id, plan_key, tier, days, start_date, price_per_day, total, address_id, address_text) values ('ord_1', ?, ?, ?, ?, 'veg', 'veg', 5, '2026-12-14', 1, 5, ?, 'One, Al Barsha')",
  )
    .bind(NOW, NOW, TEST_ORG, me, id)
    .run();
  expect(await removeAddress(db(), TEST_ORG, me, asha.id, id)).toEqual({ ok: true });
  expect(await book(me)).toEqual([["Two", true]]);
  expect(await env.DB.prepare("select address_id, address_text from orders").first()).toEqual({ address_id: null, address_text: "One, Al Barsha" });
});

test("the book has a limit", async () => {
  const me = await linked(asha);
  for (let i = 0; i < MAX_ADDRESSES; i++) await add(me, `B${i}`);
  expect(await add(me, "Extra")).toEqual({ ok: false, code: "too_many" });
});

test("the phone can be changed; the rest of the profile only fills what is missing", async () => {
  const me = await linked(asha);
  const row = () => env.DB.prepare("select name, phone, dietary from customers where id = ?").bind(me).first();
  expect(await saveProfile(db(), TEST_ORG, me, asha.id, { phone: "nope" })).toEqual({ ok: false, code: "invalid" });
  await saveProfile(db(), TEST_ORG, me, asha.id, { name: "Asha K", phone: "+971501234567", dietary: "No nuts" });
  await saveProfile(db(), TEST_ORG, me, asha.id, { phone: "+971509999999", dietary: "Anything" });
  expect(await row()).toEqual({ name: "Asha K", phone: "+971509999999", dietary: "No nuts" });
  await saveProfile(db(), TEST_ORG, me, asha.id, { name: "Asha Khan" });
  expect(await row()).toEqual({ name: "Asha Khan", phone: "+971509999999", dietary: "No nuts" });
  await env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name, phone) values ('cus_other', ?, ?, ?, 'Other', '+971501111111')").bind(NOW, NOW, TEST_ORG).run();
  expect(await saveProfile(db(), TEST_ORG, me, asha.id, { phone: "050 111 1111" })).toEqual({ ok: false, code: "phone_taken" });
  expect(await row()).toMatchObject({ phone: "+971509999999" });
});

test("a mail on/off change is logged against the address and who did it", async () => {
  await env.DB.prepare("insert or ignore into users (id, name, email, status, created_at, updated_at) values ('usr_a', 'Asha', 'asha@x.io', 'active', ?, ?)").bind(NOW, NOW).run();
  await logMail(db(), TEST_ORG, asha.id, "Asha@x.io", "marketing.off");
  const rows = await env.DB.prepare("select action, actor_id, target from audit_log").all();
  expect(rows.results).toEqual([{ action: "marketing.off", actor_id: asha.id, target: "asha@x.io" }]);
});
