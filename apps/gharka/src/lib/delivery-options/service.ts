import { atomic, newId } from "@foundry/database";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";
import { sortedWeekdays } from "../rules";
import type { SaveDurationInput, SaveFrequencyInput, SetOptionActiveInput } from "./schemas";

export type Frequency = { id: string; name: string; weekdays: string[]; active: boolean };
export type Duration = { id: string; days: number; label: string | null; active: boolean };
export type OptionResult = { ok: true; id: string } | { ok: false; code: "duplicate" | "not_found" };

const TABLES = { frequency: "delivery_frequencies", duration: "duration_packages" } as const;
const notFound = { ok: false, code: "not_found" } as const;
const duplicate = { ok: false, code: "duplicate" } as const;

// What a new order can be bought as: which weekdays it delivers on, and the usual lengths.
export function createDeliveryOptionsService(db: CrmDb, org: string) {
  async function write(actor: Actor, action: string, id: string, data: object, query: ReturnType<typeof sql>): Promise<OptionResult> {
    const at = Date.now();
    const [res] = await atomic(db, () => [
      query,
      {
        onlyIfPreviousChanged: 1 as const,
        query: sql`INSERT INTO audit_log (id, created_at, created_by, organization_id, action, actor_id, target, data)
          SELECT ${newId("aud")}, ${at}, ${actor.userId}, ${org}, ${action}, ${actor.userId}, ${id}, ${JSON.stringify(data)}`,
      },
    ]);
    return (res as { meta: { changes: number } }).meta.changes > 0 ? { ok: true, id } : notFound;
  }
  const taken = async (table: string, where: ReturnType<typeof sql>, id?: string) =>
    (await db.all(sql`SELECT 1 FROM ${sql.identifier(table)} WHERE organization_id = ${org} AND ${where} AND id <> ${id ?? ""} LIMIT 1`)).length > 0;

  return {
    async list(): Promise<{ frequencies: Frequency[]; durations: Duration[] }> {
      const [frequencies, durations] = await Promise.all([
        db.all<{ id: string; name: string; weekdays: string | null; active: number }>(
          sql`SELECT id, name, weekdays, active FROM delivery_frequencies WHERE organization_id = ${org} ORDER BY days_per_week DESC, name`,
        ),
        db.all<{ id: string; days: number; label: string | null; active: number }>(sql`SELECT id, days, label, active FROM duration_packages WHERE organization_id = ${org} ORDER BY days`),
      ]);
      return {
        frequencies: frequencies.map((f) => ({ id: f.id, name: f.name, weekdays: JSON.parse(f.weekdays ?? "[]") as string[], active: Boolean(f.active) })),
        durations: durations.map((d) => ({ id: d.id, days: d.days, label: d.label, active: Boolean(d.active) })),
      };
    },

    async saveFrequency(input: SaveFrequencyInput, actor: Actor): Promise<OptionResult> {
      const name = input.name.trim();
      if (await taken("delivery_frequencies", sql`lower(name) = ${name.toLowerCase()}`, input.id)) return duplicate;
      const weekdays = sortedWeekdays(input.weekdays);
      const days = JSON.stringify(weekdays);
      const at = Date.now();
      const id = input.id ?? newId("frq");
      return write(actor, input.id ? "frequency.update" : "frequency.create", id, { name, weekdays }, input.id
        ? sql`UPDATE delivery_frequencies SET name = ${name}, weekdays = ${days}, days_per_week = ${weekdays.length}, updated_at = ${at}, updated_by = ${actor.userId}
            WHERE id = ${id} AND organization_id = ${org}`
        : sql`INSERT INTO delivery_frequencies (id, created_at, created_by, updated_at, updated_by, organization_id, key, name, days_per_week, weekdays)
            VALUES (${id}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${id}, ${name}, ${weekdays.length}, ${days})`);
    },

    async saveDuration(input: SaveDurationInput, actor: Actor): Promise<OptionResult> {
      if (await taken("duration_packages", sql`days = ${input.days}`, input.id)) return duplicate;
      const at = Date.now();
      const id = input.id ?? newId("dur");
      const label = input.label || null;
      // An omitted label keeps the stored name; only an explicit "" clears it.
      const labelSet = input.label === undefined ? sql`` : sql`label = ${label}, `;
      return write(actor, input.id ? "duration.update" : "duration.create", id, { days: input.days, label }, input.id
        ? sql`UPDATE duration_packages SET days = ${input.days}, ${labelSet}updated_at = ${at}, updated_by = ${actor.userId} WHERE id = ${id} AND organization_id = ${org}`
        : sql`INSERT INTO duration_packages (id, created_at, created_by, updated_at, updated_by, organization_id, days, label)
            VALUES (${id}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${input.days}, ${label})`);
    },

    setActive({ kind, id, active }: SetOptionActiveInput, actor: Actor): Promise<OptionResult> {
      return write(actor, `${kind}.update`, id, { active }, sql`UPDATE ${sql.identifier(TABLES[kind])} SET active = ${active ? 1 : 0}, updated_at = ${Date.now()},
          updated_by = ${actor.userId} WHERE id = ${id} AND organization_id = ${org}`);
    },
  };
}
