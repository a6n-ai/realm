import { atomic, newId } from "@foundry/database";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";
import { isStaffEmail } from "../auth/membership";
import { createLeadSourceService } from "../lead-sources/service";
import { pageAt } from "../paging";
import { normalizePhone, phoneNeedle } from "./phone";
import type { AddressInput, CreateCustomerInput, ListInput, UpdateCustomerInput } from "./schemas";

export const PAGE_SIZE = 25;
const DAY_MS = 86_400_000;

export type CustomerRow = { id: string; name: string; email: string | null; phone: string | null; source: string | null; area: string | null; signedUp: boolean; createdAt: number };
export type AddressRow = { id: string; label: string; building: string; street: string | null; area: string; emirate: string; instructions: string | null; isDefault: boolean };
export type CustomerDetail = CustomerRow & { notes: string | null; dietary: string | null; addresses: AddressRow[] };
export type CustomerResult = { ok: true; id: string } | { ok: false; code: "invalid" | "not_found" | "duplicate" | "staff_email" };

type Raw = Record<string, string | number | null>;
const ORDER = { newest: sql`c.created_at DESC`, oldest: sql`c.created_at ASC`, name: sql`c.name COLLATE NOCASE ASC` } as const;

const toRow = (r: Raw): CustomerRow => ({
  id: r.id as string,
  name: r.name as string,
  email: r.email as string | null,
  phone: r.phone as string | null,
  source: r.source as string | null,
  area: (r.area as string | null) ?? null,
  signedUp: r.user_id != null,
  createdAt: r.created_at as number,
});
const toAddress = (r: Raw): AddressRow => ({
  id: r.id as string,
  label: r.label as string,
  building: r.building as string,
  street: r.street as string | null,
  area: r.area as string,
  emirate: r.emirate as string,
  instructions: r.instructions as string | null,
  isDefault: r.is_default === 1,
});

const isUnique = (e: unknown) => /UNIQUE constraint failed/i.test(String((e as { cause?: unknown })?.cause ?? e));

export function createCustomerService(db: CrmDb, org: string) {
  const sources = createLeadSourceService(db, org);
  const audit = (actor: Actor, action: string, target: string, data: Record<string, unknown>) =>
    sql`INSERT INTO audit_log (id, created_at, created_by, organization_id, action, actor_id, target, data)
      SELECT ${newId("aud")}, ${Date.now()}, ${actor.userId}, ${org}, ${action}, ${actor.userId}, ${target}, ${JSON.stringify(data)}`;

  const insertAddress = (customerId: string, a: AddressInput, isDefault: boolean, actor: Actor, now: number) =>
    sql`INSERT INTO customer_addresses (id, created_at, created_by, updated_at, updated_by, organization_id, customer_id, label, building, street, area, emirate, instructions, is_default)
      VALUES (${newId("cad")}, ${now}, ${actor.userId}, ${now}, ${actor.userId}, ${org}, ${customerId}, ${a.label}, ${a.building}, ${a.street ?? null}, ${a.area}, ${a.emirate}, ${a.instructions ?? null}, ${isDefault ? 1 : 0})`;

  // A phone that is not a phone is refused, not stored half-cleaned.
  const phoneOf = (raw: string | undefined) => (raw ? normalizePhone(raw) : undefined);

  return {
    async list(input: ListInput): Promise<{ rows: CustomerRow[]; page: number; pages: number }> {
      const like = input.q ? `%${phoneNeedle(input.q.toLowerCase())}%` : null;
      const from = sql`FROM customers c
        LEFT JOIN customer_addresses a ON a.customer_id = c.id AND a.is_default = 1
        WHERE c.organization_id = ${org}
          ${input.app === "yes" ? sql`AND c.user_id IS NOT NULL` : input.app === "no" ? sql`AND c.user_id IS NULL` : sql``}
          ${input.emirate ? sql`AND a.emirate = ${input.emirate}` : sql``}
          ${like ? sql`AND (lower(c.name) LIKE ${like} OR c.email LIKE ${like} OR c.phone LIKE ${like})` : sql``}`;
      const [n] = await db.all<{ n: number }>(sql`SELECT count(*) AS n ${from}`);
      const { page, pages, offset } = pageAt(n!.n, input.page, PAGE_SIZE);
      const rows = await db.all<Raw>(sql`SELECT c.*, a.area ${from} ORDER BY ${ORDER[input.sort]} LIMIT ${PAGE_SIZE} OFFSET ${offset}`);
      return { rows: rows.map(toRow), page, pages };
    },

    async stats(now: number) {
      const [s] = await db.all<{ total: number; week: number; signedUp: number }>(sql`SELECT count(*) AS total,
          sum(created_at >= ${now - 7 * DAY_MS}) AS week, sum(user_id IS NOT NULL) AS signedUp
        FROM customers WHERE organization_id = ${org}`);
      return { total: s?.total ?? 0, week: s?.week ?? 0, signedUp: s?.signedUp ?? 0 };
    },

    async get(id: string): Promise<CustomerDetail | null> {
      const [c] = await db.all<Raw>(sql`SELECT * FROM customers WHERE id = ${id} AND organization_id = ${org}`);
      if (!c) return null;
      const addresses = (
        await db.all<Raw>(sql`SELECT * FROM customer_addresses WHERE customer_id = ${id} AND organization_id = ${org} ORDER BY is_default DESC, created_at`)
      ).map(toAddress);
      return { ...toRow({ ...c, area: addresses.find((a) => a.isDefault)?.area ?? null }), notes: c.notes as string | null, dietary: c.dietary as string | null, addresses };
    },

    async create(input: CreateCustomerInput, actor: Actor): Promise<CustomerResult> {
      if (!(await sources.accepts(input.source))) return { ok: false, code: "invalid" };
      const phone = phoneOf(input.phone);
      if (phone === null) return { ok: false, code: "invalid" };
      if (input.email && (await isStaffEmail(db, input.email))) return { ok: false, code: "staff_email" };
      const id = newId("cus");
      const now = Date.now();
      try {
        await atomic(db, () => [
          sql`INSERT INTO customers (id, created_at, created_by, updated_at, updated_by, organization_id, name, email, phone, source, notes, dietary)
            VALUES (${id}, ${now}, ${actor.userId}, ${now}, ${actor.userId}, ${org}, ${input.name}, ${input.email ?? null}, ${phone ?? null}, ${input.source ?? null}, ${input.notes ?? null}, ${input.dietary ?? null})`,
          ...(input.address ? [insertAddress(id, input.address, true, actor, now)] : []),
          audit(actor, "customer.create", id, { name: input.name }),
        ]);
      } catch (e) {
        if (isUnique(e)) return { ok: false, code: "duplicate" };
        throw e;
      }
      return { ok: true, id };
    },

    async update(input: UpdateCustomerInput, actor: Actor): Promise<CustomerResult> {
      const [had] = await db.all<{ source: string | null; email: string | null }>(sql`SELECT source, email FROM customers WHERE id = ${input.id} AND organization_id = ${org}`);
      if (!(await sources.accepts(input.source, had?.source))) return { ok: false, code: "invalid" };
      const phone = phoneOf(input.phone);
      if (phone === null) return { ok: false, code: "invalid" };
      // Only a change of email is refused, so a record that already carries one stays editable.
      const moved = input.email && input.email.toLowerCase() !== had?.email?.toLowerCase();
      if (moved && (await isStaffEmail(db, input.email!))) return { ok: false, code: "staff_email" };
      try {
        const [upd] = await atomic(db, () => [
          sql`UPDATE customers SET name = ${input.name}, email = ${input.email ?? null}, phone = ${phone ?? null}, source = ${input.source ?? null},
              notes = ${input.notes ?? null}, dietary = ${input.dietary ?? null}, updated_at = ${Date.now()}, updated_by = ${actor.userId}
            WHERE id = ${input.id} AND organization_id = ${org}`,
          { onlyIfPreviousChanged: 1 as const, query: audit(actor, "customer.update", input.id, { name: input.name }) },
        ]);
        return (upd as { meta?: { changes?: number } })?.meta?.changes === 1 ? { ok: true, id: input.id } : { ok: false, code: "not_found" };
      } catch (e) {
        if (isUnique(e)) return { ok: false, code: "duplicate" };
        throw e;
      }
    },

    async addAddress(input: AddressInput & { customerId: string; isDefault: boolean }, actor: Actor): Promise<CustomerResult> {
      const [c] = await db.all<{ n: number }>(sql`SELECT count(a.id) AS n FROM customers c LEFT JOIN customer_addresses a ON a.customer_id = c.id
        WHERE c.id = ${input.customerId} AND c.organization_id = ${org} GROUP BY c.id`);
      if (!c) return { ok: false, code: "not_found" };
      // The first address is the default whatever the form says.
      const isDefault = input.isDefault || c.n === 0;
      const now = Date.now();
      await atomic(db, () => [
        ...(isDefault ? [sql`UPDATE customer_addresses SET is_default = 0 WHERE customer_id = ${input.customerId} AND organization_id = ${org}`] : []),
        insertAddress(input.customerId, input, isDefault, actor, now),
        audit(actor, "customer.address.add", input.customerId, { area: input.area }),
      ]);
      return { ok: true, id: input.customerId };
    },
  };
}
