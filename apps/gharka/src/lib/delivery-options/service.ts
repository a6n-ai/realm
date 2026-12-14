import { atomic, newId } from "@foundry/database";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";
import { lengthLabel, type OrderPeriod, type PeriodUnit, setKey } from "../order-periods/period";
import { sortedWeekdays, type WeekdayCode } from "../rules";
import type { MovePeriodInput, SaveDurationInput, SaveFrequencyInput, SavePeriodInput, SetOptionActiveInput, SetPeriodActiveInput } from "./schemas";

export type Frequency = { id: string; name: string; weekdays: string[]; active: boolean };
export type Duration = { id: string; days: number; label: string | null; active: boolean };
export type OptionResult = { ok: true; id: string } | { ok: false; code: "duplicate" | "not_found" };

const TABLES = { frequency: "delivery_frequencies", duration: "duration_packages" } as const;
const notFound = { ok: false, code: "not_found" } as const;
const duplicate = { ok: false, code: "duplicate" } as const;

const audit = (actor: Actor, org: string, action: string, id: string, data: object) => sql`INSERT INTO audit_log (id, created_at, created_by, organization_id, action, actor_id, target, data)
  SELECT ${newId("aud")}, ${Date.now()}, ${actor.userId}, ${org}, ${action}, ${actor.userId}, ${id}, ${JSON.stringify(data)}`;

const writer = (db: CrmDb, org: string) =>
  async function write(actor: Actor, action: string, id: string, data: object, query: ReturnType<typeof sql>): Promise<OptionResult> {
    const [res] = await atomic(db, () => [query, { onlyIfPreviousChanged: 1 as const, query: audit(actor, org, action, id, data) }]);
    return (res as { meta: { changes: number } }).meta.changes > 0 ? { ok: true, id } : notFound;
  };

type PeriodRow = {
  id: string; label: string | null; days: number; unit: PeriodUnit; day_sets: string; max_count: number; sort_order: number; active: number;
  max_pauses: number | null; max_pause_days_total: number | null; max_pause_stretch_days: number | null;
};

// What a plan is sold as: a length, the weekday sets it can run on, and how many a customer may take.
export function createOrderPeriodsService(db: CrmDb, org: string) {
  const write = writer(db, org);

  async function list(): Promise<OrderPeriod[]> {
    const rows = await db.all<PeriodRow>(sql`SELECT id, label, days, unit, day_sets, max_count, sort_order, active, max_pauses, max_pause_days_total, max_pause_stretch_days
      FROM duration_packages WHERE organization_id = ${org} AND day_sets <> '[]' ORDER BY sort_order, label`);
    return rows.map((r) => ({
      id: r.id,
      // Rows older than named periods have no label.
      label: r.label ?? lengthLabel(r),
      days: r.days,
      unit: r.unit,
      daySets: JSON.parse(r.day_sets) as WeekdayCode[][],
      maxCount: r.max_count,
      sortOrder: r.sort_order,
      active: Boolean(r.active),
      maxPauses: r.max_pauses,
      maxPauseDaysTotal: r.max_pause_days_total,
      maxPauseStretchDays: r.max_pause_stretch_days,
    }));
  }

  return {
    list,

    async save(input: SavePeriodInput, actor: Actor): Promise<OptionResult> {
      const { days, unit, maxCount } = input;
      const label = input.label.trim();
      const [taken] = await db.all(sql`SELECT 1 FROM duration_packages WHERE organization_id = ${org} AND lower(label) = ${label.toLowerCase()} AND id <> ${input.id ?? ""} LIMIT 1`);
      if (taken) return duplicate;
      const daySets = [...new Set(input.daySets.map(setKey))].map((k) => k.split(","));
      const sets = JSON.stringify(daySets);
      const at = Date.now();
      const id = input.id ?? newId("dur");
      return write(actor, input.id ? "period.update" : "period.create", id, { label, days, unit, daySets, maxCount }, input.id
        ? sql`UPDATE duration_packages SET label = ${label}, days = ${days}, unit = ${unit}, day_sets = ${sets}, max_count = ${maxCount}, updated_at = ${at}, updated_by = ${actor.userId}
            WHERE id = ${id} AND organization_id = ${org}`
        : sql`INSERT INTO duration_packages (id, created_at, created_by, updated_at, updated_by, organization_id, days, label, unit, day_sets, max_count, sort_order)
            SELECT ${id}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${days}, ${label}, ${unit}, ${sets}, ${maxCount}, coalesce(max(sort_order), -1) + 1
            FROM duration_packages WHERE organization_id = ${org}`);
    },

    setActive({ id, active }: SetPeriodActiveInput, actor: Actor): Promise<OptionResult> {
      return write(actor, "period.update", id, { active }, sql`UPDATE duration_packages SET active = ${active ? 1 : 0}, updated_at = ${Date.now()},
          updated_by = ${actor.userId} WHERE id = ${id} AND organization_id = ${org}`);
    },

    async move({ id, direction }: MovePeriodInput, actor: Actor): Promise<OptionResult> {
      const ids = (await list()).map((p) => p.id);
      const from = ids.indexOf(id);
      if (from < 0) return notFound;
      const to = from + (direction === "up" ? -1 : 1);
      if (to < 0 || to >= ids.length) return { ok: true, id };
      [ids[from], ids[to]] = [ids[to], ids[from]];
      const at = Date.now();
      // The whole list is renumbered, so rows that tie still move.
      await atomic(db, () => [
        ...ids.map((row, i) => sql`UPDATE duration_packages SET sort_order = ${i}, updated_at = ${at}, updated_by = ${actor.userId}
          WHERE id = ${row} AND organization_id = ${org} AND sort_order <> ${i}`),
        audit(actor, org, "period.move", id, { direction }),
      ]);
      return { ok: true, id };
    },
  };
}

// shortcut: only the old catalog Delivery page still calls this; delete both with the Settings > Order periods page.
export function createDeliveryOptionsService(db: CrmDb, org: string) {
  const write = writer(db, org);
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
