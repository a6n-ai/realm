import { atomic, newId } from "@foundry/database";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";
import { pageAt } from "../paging";
import type { ProductListInput, SaveCategoryInput, SaveProductInput } from "./schemas";

export const PRODUCT_PAGE = 25;

export type CategoryRow = { id: string; key: string; name: string; blurb: string | null; active: boolean; sort: number; products: number };
export type ProductRow = {
  id: string;
  categoryId: string;
  categoryName: string;
  key: string;
  name: string;
  description: string | null;
  price: number | null;
  occasions: string | null;
  active: boolean;
};
export type CatalogResult = { ok: true; id: string } | { ok: false; code: "duplicate" | "not_found" | "invalid" };
export type ShopCategory = { key: string; name: string; blurb: string | null; products: { key: string; name: string; description: string | null; price: number | null; occasions: string | null }[] };

type Raw = Record<string, string | number | null>;

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48);
const isUnique = (e: unknown) => {
  for (let x = e as { message?: string; cause?: unknown } | undefined; x; x = x.cause as typeof x) if (/UNIQUE/i.test(x.message ?? "")) return true;
  return false;
};
// A name with no Latin letters or digits gets a made-up key.
const keyFor = (name: string) => slug(name) || `item-${crypto.randomUUID().slice(0, 8)}`;
const needle = (q: string) => `%${q.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

const toProduct = (r: Raw): ProductRow => ({
  id: r.id as string,
  categoryId: r.category_id as string,
  categoryName: r.category_name as string,
  key: r.key as string,
  name: r.name as string,
  description: r.description as string | null,
  price: r.price as number | null,
  occasions: r.occasions as string | null,
  active: r.active === 1,
});

export function createCatalogService(db: CrmDb, org: string, now: () => number = Date.now) {
  return {
    async categories(): Promise<CategoryRow[]> {
      const rows = await db.all<Raw>(sql`SELECT c.*, (SELECT count(*) FROM products p WHERE p.category_id = c.id) AS products
        FROM categories c WHERE c.organization_id = ${org} ORDER BY c.sort, c.name`);
      return rows.map((r) => ({ id: r.id as string, key: r.key as string, name: r.name as string, blurb: r.blurb as string | null, active: r.active === 1, sort: r.sort as number, products: r.products as number }));
    },

    async saveCategory(input: SaveCategoryInput, actor: Actor): Promise<CatalogResult> {
      const at = now();
      try {
        if (input.id) {
          const [res] = await atomic(db, () => [
            sql`UPDATE categories SET name = ${input.name}, blurb = ${input.blurb ?? null}, active = ${input.active ? 1 : 0}, updated_at = ${at}, updated_by = ${actor.userId}
              WHERE id = ${input.id} AND organization_id = ${org}`,
          ]);
          return (res as { meta?: { changes?: number } })?.meta?.changes === 1 ? { ok: true, id: input.id } : { ok: false, code: "not_found" };
        }
        const id = newId("cat");
        await atomic(db, () => [
          sql`INSERT INTO categories (id, created_at, created_by, updated_at, updated_by, organization_id, key, name, blurb, active, sort)
            VALUES (${id}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${keyFor(input.name)}, ${input.name}, ${input.blurb ?? null}, ${input.active ? 1 : 0},
              (SELECT coalesce(max(sort), -1) + 1 FROM categories WHERE organization_id = ${org}))`,
        ]);
        return { ok: true, id };
      } catch (e) {
        if (isUnique(e)) return { ok: false, code: "duplicate" };
        throw e;
      }
    },

    async products(input: ProductListInput): Promise<{ rows: ProductRow[]; page: number; pages: number }> {
      const like = input.q ? needle(input.q) : null;
      const where = sql`WHERE p.organization_id = ${org}
        ${input.categoryId ? sql`AND p.category_id = ${input.categoryId}` : sql``}
        ${like ? sql`AND (lower(p.name) LIKE ${like} ESCAPE '\\' OR lower(coalesce(p.occasions, '')) LIKE ${like} ESCAPE '\\')` : sql``}`;
      const [n] = await db.all<{ n: number }>(sql`SELECT count(*) AS n FROM products p ${where}`);
      const { page, pages, offset } = pageAt(n!.n, input.page, PRODUCT_PAGE);
      const rows = await db.all<Raw>(sql`SELECT p.*, c.name AS category_name FROM products p JOIN categories c ON c.id = p.category_id
        ${where} ORDER BY c.sort, p.sort, p.name LIMIT ${PRODUCT_PAGE} OFFSET ${offset}`);
      return { rows: rows.map(toProduct), page, pages };
    },

    async product(id: string): Promise<ProductRow | null> {
      const [r] = await db.all<Raw>(sql`SELECT p.*, c.name AS category_name FROM products p JOIN categories c ON c.id = p.category_id
        WHERE p.id = ${id} AND p.organization_id = ${org}`);
      return r ? toProduct(r) : null;
    },

    async saveProduct(input: SaveProductInput, actor: Actor): Promise<CatalogResult> {
      const [cat] = await db.all<{ id: string }>(sql`SELECT id FROM categories WHERE id = ${input.categoryId} AND organization_id = ${org}`);
      if (!cat) return { ok: false, code: "invalid" };
      const at = now();
      try {
        if (input.id) {
          const [res] = await atomic(db, () => [
            sql`UPDATE products SET category_id = ${input.categoryId}, name = ${input.name}, description = ${input.description ?? null}, price = ${input.price},
                occasions = ${input.occasions ?? null}, active = ${input.active ? 1 : 0}, updated_at = ${at}, updated_by = ${actor.userId}
              WHERE id = ${input.id} AND organization_id = ${org}`,
          ]);
          return (res as { meta?: { changes?: number } })?.meta?.changes === 1 ? { ok: true, id: input.id } : { ok: false, code: "not_found" };
        }
        const id = newId("prd");
        await atomic(db, () => [
          sql`INSERT INTO products (id, created_at, created_by, updated_at, updated_by, organization_id, category_id, key, name, description, price, occasions, active, sort)
            VALUES (${id}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${input.categoryId}, ${keyFor(input.name)}, ${input.name}, ${input.description ?? null},
              ${input.price}, ${input.occasions ?? null}, ${input.active ? 1 : 0}, (SELECT coalesce(max(sort), -1) + 1 FROM products WHERE organization_id = ${org}))`,
        ]);
        return { ok: true, id };
      } catch (e) {
        if (isUnique(e)) return { ok: false, code: "duplicate" };
        throw e;
      }
    },

    /** What the public shop shows: live categories with their live products, in order. */
    async shop(): Promise<ShopCategory[]> {
      const rows = await db.all<Raw>(sql`SELECT c.key AS ckey, c.name AS cname, c.blurb AS cblurb, p.key, p.name, p.description, p.price, p.occasions
        FROM categories c JOIN products p ON p.category_id = c.id AND p.active = 1
        WHERE c.organization_id = ${org} AND c.active = 1 ORDER BY c.sort, c.name, p.sort, p.name`);
      const out = new Map<string, ShopCategory>();
      for (const r of rows) {
        const key = r.ckey as string;
        const cat = out.get(key) ?? { key, name: r.cname as string, blurb: r.cblurb as string | null, products: [] };
        cat.products.push({ key: r.key as string, name: r.name as string, description: r.description as string | null, price: r.price as number | null, occasions: r.occasions as string | null });
        out.set(key, cat);
      }
      return [...out.values()];
    },
  };
}
