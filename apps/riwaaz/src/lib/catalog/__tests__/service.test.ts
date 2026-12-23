import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, ensureTestOrg, insertOrg, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { saveProductSchema } from "../schemas";
import { createCatalogService } from "../service";

const staff = actorOf("usr_c", "Chitra", "admin");
const svc = (org = TEST_ORG) => createCatalogService(getDb(env), org);

beforeAll(applyMigrations);

beforeEach(async () => {
  await ensureTestOrg();
  await env.DB.batch([
    env.DB.prepare("delete from products"),
    env.DB.prepare("delete from categories"),
    env.DB.prepare("insert or ignore into users (id, name, email, status, created_at, updated_at) values ('usr_c', 'Chitra', 'c@x.io', 'active', 1, 1)"),
  ]);
});

const category = async (name: string, active = true) => {
  const r = await svc().saveCategory({ name, active }, staff);
  if (!r.ok) throw new Error(`category ${name}: ${r.code}`);
  return r.id;
};

test("a category takes its key from the name and a second one with that name is refused", async () => {
  await category("Wedding Hampers");
  const [c] = await svc().categories();
  expect(c).toMatchObject({ key: "wedding-hampers", name: "Wedding Hampers", active: true, products: 0 });
  expect(await svc().saveCategory({ name: "Wedding hampers", active: true }, staff)).toEqual({ ok: false, code: "duplicate" });
});

test("editing a category keeps its key", async () => {
  const id = await category("Flowers");
  expect(await svc().saveCategory({ id, name: "Fresh Flowers", blurb: "Same day", active: true }, staff)).toEqual({ ok: true, id });
  expect((await svc().categories())[0]).toMatchObject({ key: "flowers", name: "Fresh Flowers", blurb: "Same day" });
  expect(await svc().saveCategory({ id: "cat_missing", name: "X", active: true }, staff)).toEqual({ ok: false, code: "not_found" });
});

test("products need a category of this organisation; a null price means made to order", async () => {
  const id = await category("Hampers");
  const other = await insertOrg();
  const foreign = await createCatalogService(getDb(env), other).saveCategory({ name: "Theirs", active: true }, staff);
  if (!foreign.ok) throw new Error("setup");
  const base = { name: "Diwali Box", description: undefined, occasions: "diwali,gifting", active: true };
  expect(await svc().saveProduct({ ...base, categoryId: foreign.id, price: 129900 }, staff)).toEqual({ ok: false, code: "invalid" });
  const made = await svc().saveProduct({ ...base, categoryId: id, price: 129900 }, staff);
  const custom = await svc().saveProduct({ ...base, name: "Custom Trousseau", categoryId: id, price: null }, staff);
  if (!made.ok || !custom.ok) throw new Error("save failed");
  expect((await svc().product(made.id))).toMatchObject({ key: "diwali-box", price: 129900, categoryName: "Hampers" });
  expect((await svc().product(custom.id))?.price).toBeNull();
  expect(await svc().saveProduct({ ...base, categoryId: id, price: 1 }, staff)).toEqual({ ok: false, code: "duplicate" });
  expect(await svc(other).product(made.id)).toBeNull();
});

test("the shop shows only live categories and live products, in order", async () => {
  const a = await category("Hampers");
  const b = await category("Flowers");
  const hidden = await category("Archive", false);
  const p = (categoryId: string, name: string, active = true) => svc().saveProduct({ categoryId, name, price: 100, active, occasions: undefined, description: undefined }, staff);
  await p(a, "Box"); await p(a, "Retired", false); await p(b, "Roses"); await p(hidden, "Old");
  const shop = await svc().shop();
  expect(shop.map((c) => [c.key, c.products.map((x) => x.name)])).toEqual([["hampers", ["Box"]], ["flowers", ["Roses"]]]);
});

test("the product list filters by category and by text, with % taken literally", async () => {
  const a = await category("Hampers");
  const b = await category("Flowers");
  const p = (categoryId: string, name: string, occasions?: string) => svc().saveProduct({ categoryId, name, price: 100, active: true, occasions, description: undefined }, staff);
  await p(a, "Box", "wedding"); await p(b, "Roses", "anniversary");
  expect((await svc().products({ page: 1 })).rows.map((r) => r.name)).toEqual(["Box", "Roses"]);
  expect((await svc().products({ categoryId: b, page: 1 })).rows.map((r) => r.name)).toEqual(["Roses"]);
  expect((await svc().products({ q: "WEDD", page: 1 })).rows.map((r) => r.name)).toEqual(["Box"]);
  expect((await svc().products({ q: "%", page: 1 })).rows).toEqual([]);
});

test("price must be a whole number of paise, never negative", () => {
  const ok = { categoryId: "c", name: "n" };
  expect(saveProductSchema.safeParse({ ...ok, price: 100 }).success).toBe(true);
  expect(saveProductSchema.safeParse({ ...ok, price: -1 }).success).toBe(false);
  expect(saveProductSchema.safeParse({ ...ok, price: 1.5 }).success).toBe(false);
  expect(saveProductSchema.parse(ok).price).toBeNull();
});
