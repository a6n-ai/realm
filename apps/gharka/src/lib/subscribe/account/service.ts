import { atomic, newId } from "@foundry/database";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../../db/client";
import { normalizePhone } from "../../customers/phone";
import type { AddressInput } from "../../customers/schemas";
import type { ProfileInput, SaveAddressInput } from "./schemas";

export type SavedAddress = AddressInput & { id: string; isDefault: boolean };
export type AddressResult = { ok: true } | { ok: false; code: "not_found" | "too_many" };

export const MAX_ADDRESSES = 10;

// Every statement names the owner as well as the row: an id alone is never enough.
const mine = (org: string, customerId: string) => sql`customer_id = ${customerId} AND organization_id = ${org}`;

const audit = (org: string, userId: string, action: string, target: string) =>
  sql`INSERT INTO audit_log (id, created_at, created_by, organization_id, action, actor_id, target, data)
    SELECT ${newId("aud")}, ${Date.now()}, ${userId}, ${org}, ${action}, ${userId}, ${target}, '{}'`;

const owns = async (db: CrmDb, org: string, customerId: string, id: string) =>
  (await db.all(sql`SELECT id FROM customer_addresses WHERE id = ${id} AND ${mine(org, customerId)}`)).length > 0;

const makeDefault = (org: string, customerId: string, id: string) => [
  sql`UPDATE customer_addresses SET is_default = 0 WHERE ${mine(org, customerId)}`,
  sql`UPDATE customer_addresses SET is_default = 1 WHERE id = ${id} AND ${mine(org, customerId)}`,
];

export async function listAddresses(db: CrmDb, org: string, customerId: string): Promise<SavedAddress[]> {
  const rows = await db.all<{ id: string; label: string; building: string; street: string | null; area: string; emirate: string; instructions: string | null; is_default: number }>(
    sql`SELECT id, label, building, street, area, emirate, instructions, is_default FROM customer_addresses
      WHERE ${mine(org, customerId)} ORDER BY is_default DESC, created_at, rowid`,
  );
  return rows.map(({ is_default, street, instructions, emirate, ...a }) => ({
    ...a,
    street: street ?? undefined,
    instructions: instructions ?? undefined,
    emirate: emirate as AddressInput["emirate"],
    isDefault: is_default === 1,
  }));
}

/** Adds an address, or edits one of the customer's own. Running orders keep the address text they were sold with. */
export async function saveAddress(db: CrmDb, org: string, customerId: string, userId: string, input: SaveAddressInput): Promise<AddressResult> {
  const a = input.address;
  const now = Date.now();
  if (input.id) {
    const id = input.id;
    if (!(await owns(db, org, customerId, id))) return { ok: false, code: "not_found" };
    await atomic(db, () => [
      sql`UPDATE customer_addresses SET label = ${a.label}, building = ${a.building}, street = ${a.street ?? null}, area = ${a.area}, emirate = ${a.emirate},
          instructions = ${a.instructions ?? null}, updated_at = ${now}, updated_by = ${userId}
        WHERE id = ${id} AND ${mine(org, customerId)}`,
      ...(input.isDefault ? makeDefault(org, customerId, id) : []),
      audit(org, userId, "customer.address.update", customerId),
    ]);
    return { ok: true };
  }

  const [count] = await db.all<{ n: number }>(sql`SELECT count(*) AS n FROM customer_addresses WHERE ${mine(org, customerId)}`);
  if ((count?.n ?? 0) >= MAX_ADDRESSES) return { ok: false, code: "too_many" };
  await atomic(db, () => [
    ...(input.isDefault ? [sql`UPDATE customer_addresses SET is_default = 0 WHERE ${mine(org, customerId)}`] : []),
    // The first address is the default whatever the form says.
    sql`INSERT INTO customer_addresses (id, created_at, created_by, updated_at, updated_by, organization_id, customer_id, label, building, street, area, emirate, instructions, is_default)
      SELECT ${newId("cad")}, ${now}, ${userId}, ${now}, ${userId}, ${org}, ${customerId}, ${a.label}, ${a.building}, ${a.street ?? null}, ${a.area}, ${a.emirate}, ${a.instructions ?? null},
        NOT EXISTS (SELECT 1 FROM customer_addresses WHERE ${mine(org, customerId)} AND is_default = 1)`,
    audit(org, userId, "customer.address.add", customerId),
  ]);
  return { ok: true };
}

export async function setDefaultAddress(db: CrmDb, org: string, customerId: string, userId: string, id: string): Promise<AddressResult> {
  if (!(await owns(db, org, customerId, id))) return { ok: false, code: "not_found" };
  await atomic(db, () => [...makeDefault(org, customerId, id), audit(org, userId, "customer.address.default", customerId)]);
  return { ok: true };
}

export async function removeAddress(db: CrmDb, org: string, customerId: string, userId: string, id: string, now = Date.now()): Promise<AddressResult> {
  if (!(await owns(db, org, customerId, id))) return { ok: false, code: "not_found" };
  await atomic(db, () => [
    // Orders point here by foreign key; their frozen address_text stays.
    sql`UPDATE orders SET address_id = NULL WHERE address_id = ${id} AND ${mine(org, customerId)}`,
    // One-day picks of it go back to the order's address while the day can still change.
    sql`UPDATE deliveries SET address_id = NULL, address_text = NULL WHERE address_id = ${id} AND cutoff_at > ${now}
      AND order_id IN (SELECT id FROM orders WHERE ${mine(org, customerId)})`,
    sql`DELETE FROM customer_addresses WHERE id = ${id} AND ${mine(org, customerId)}`,
    // If that was the default, the newest one left takes over.
    sql`UPDATE customer_addresses SET is_default = 1
      WHERE id = (SELECT id FROM customer_addresses WHERE ${mine(org, customerId)} ORDER BY created_at DESC, rowid DESC LIMIT 1)
        AND NOT EXISTS (SELECT 1 FROM customer_addresses WHERE ${mine(org, customerId)} AND is_default = 1)`,
    audit(org, userId, "customer.address.remove", customerId),
  ]);
  return { ok: true };
}

/** The same rule as checkout: the phone can be changed; the rest only fills what the record lacks. */
export async function saveProfile(db: CrmDb, org: string, customerId: string, userId: string, input: ProfileInput): Promise<{ ok: true } | { ok: false; code: "invalid" | "phone_taken" }> {
  const phone = input.phone ? normalizePhone(input.phone) : null;
  if (input.phone && !phone) return { ok: false, code: "invalid" };
  try {
    await atomic(db, () => [
      sql`UPDATE customers SET name = CASE WHEN created_by = ${userId} THEN ${input.name ?? sql`name`} ELSE name END,
          phone = coalesce(${phone}, phone), dietary = coalesce(nullif(dietary, ''), ${input.dietary || null}),
          updated_at = ${Date.now()}, updated_by = ${userId}
        WHERE id = ${customerId} AND organization_id = ${org}`,
      audit(org, userId, "customer.profile", customerId),
    ]);
  } catch (e) {
    if (/UNIQUE constraint failed/i.test(String((e as { cause?: unknown })?.cause ?? e))) return { ok: false, code: "phone_taken" };
    throw e;
  }
  return { ok: true };
}
