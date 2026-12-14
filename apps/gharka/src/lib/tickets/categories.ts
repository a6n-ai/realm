import { atomic, newId } from "@foundry/database";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";
import { CATEGORIES, CATEGORY_LABEL, type SaveTicketCategoryInput, SUBCATEGORIES } from "./schemas";

export type TicketSubcategory = { key: string; name: string; active: boolean };
export type TicketCategory = TicketSubcategory & { subcategories: TicketSubcategory[] };
export type CategoryResult = { ok: true; key: string } | { ok: false; code: "duplicate" | "not_found" };

// What an organisation has until it edits the list: the keys tickets were stored with before the table.
const DEFAULTS: TicketCategory[] = CATEGORIES.map((c) => ({
  key: c,
  name: CATEGORY_LABEL[c],
  active: true,
  subcategories: Object.entries(SUBCATEGORIES[c]).map(([key, name]) => ({ key, name, active: true })),
}));

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40);

/** A ticket's labels from the list, falling back to the stored key for one that was deleted from the defaults. */
export function categoryLabels(list: readonly TicketCategory[], category: string, subcategory: string | null) {
  const c = list.find((x) => x.key === category);
  return { category: c?.name ?? category, subcategory: subcategory ? (c?.subcategories.find((s) => s.key === subcategory)?.name ?? subcategory) : null };
}

/** What a form offers: active ones, each with its active subcategories. Categories with none left still show. */
export const offered = (list: readonly TicketCategory[]) =>
  list.filter((c) => c.active).map((c) => ({ ...c, subcategories: c.subcategories.filter((s) => s.active) }));

export function createTicketCategoryService(db: CrmDb, org: string, now: () => number = Date.now) {
  const stored = () =>
    db.all<{ key: string; parent_key: string; name: string; active: number }>(
      sql`SELECT key, parent_key, name, active FROM ticket_categories WHERE organization_id = ${org} ORDER BY sort, name`,
    );

  async function list(): Promise<TicketCategory[]> {
    const rows = await stored();
    if (!rows.length) return DEFAULTS;
    const top = rows.filter((r) => r.parent_key === "");
    return top.map((c) => ({
      key: c.key,
      name: c.name,
      active: c.active === 1,
      subcategories: rows.filter((r) => r.parent_key === c.key).map((s) => ({ key: s.key, name: s.name, active: s.active === 1 })),
    }));
  }

  const insert = (parentKey: string, key: string, name: string, active: boolean, sort: number, actor: Actor) =>
    sql`INSERT INTO ticket_categories (id, created_at, created_by, updated_at, updated_by, organization_id, key, parent_key, name, active, sort)
      VALUES (${newId("tkc")}, ${now()}, ${actor.userId}, ${now()}, ${actor.userId}, ${org}, ${key}, ${parentKey}, ${name}, ${active ? 1 : 0}, ${sort})`;

  return {
    list,

    /**
     * Whether a new ticket may take this pair: both active. A subcategory is required when the category
     * has active ones, unless `subOptional` (customers may skip it).
     */
    async accepts(category: string, subcategory: string | null | undefined, subOptional = false): Promise<boolean> {
      const c = (await list()).find((x) => x.key === category && x.active);
      if (!c) return false;
      const subs = c.subcategories.filter((s) => s.active);
      if (!subcategory) return subOptional || !subs.length;
      return subs.some((s) => s.key === subcategory);
    },

    /** The first edit writes the built-in list, so the defaults can be renamed or switched off like any other. */
    async save(input: SaveTicketCategoryInput, actor: Actor): Promise<CategoryResult> {
      const current = await list();
      const parent = input.parentKey ? current.find((c) => c.key === input.parentKey) : null;
      if (input.parentKey && !parent) return { ok: false, code: "not_found" };
      const siblings: TicketSubcategory[] = parent ? parent.subcategories : current;
      // A name with no Latin letters or digits, say in Arabic, gets a made-up key.
      const k = input.key ?? (slug(input.name) || `c_${crypto.randomUUID().slice(0, 8)}`);
      if (input.key && !siblings.some((s) => s.key === k)) return { ok: false, code: "not_found" };
      if (!input.key && siblings.some((s) => s.key === k)) return { ok: false, code: "duplicate" };
      if (siblings.some((s) => s.key !== k && s.name.toLowerCase() === input.name.toLowerCase())) return { ok: false, code: "duplicate" };
      const parentKey = input.parentKey ?? "";
      const seed = (await stored()).length
        ? []
        : DEFAULTS.flatMap((c, i) => [insert("", c.key, c.name, true, i, actor), ...c.subcategories.map((s, j) => insert(c.key, s.key, s.name, true, j, actor))]);
      const write = input.key
        ? sql`UPDATE ticket_categories SET name = ${input.name}, active = ${input.active ? 1 : 0}, updated_at = ${now()}, updated_by = ${actor.userId}
            WHERE organization_id = ${org} AND parent_key = ${parentKey} AND key = ${k}`
        : insert(parentKey, k, input.name, input.active, siblings.length, actor);
      await atomic(db, () => [...seed, write]);
      return { ok: true, key: k };
    },
  };
}
