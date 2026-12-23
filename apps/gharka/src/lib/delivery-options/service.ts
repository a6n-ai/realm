import { atomic, newId } from "@foundry/database";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";
import { lengthLabel, type OrderPeriod, type PeriodUnit, setKey } from "../order-periods/period";
import type { WeekdayCode } from "../rules";
import type { MovePeriodInput, SavePeriodInput, SetPeriodActiveInput } from "./schemas";

export type OptionResult = { ok: true; id: string } | { ok: false; code: "duplicate" | "not_found" | "one_custom" };

const notFound = { ok: false, code: "not_found" } as const;
const duplicate = { ok: false, code: "duplicate" } as const;

const audit = (actor: Actor, org: string, action: string, id: string, data: object) => sql`INSERT INTO audit_log (id, created_at, created_by, organization_id, action, actor_id, target, data)
  SELECT ${newId("aud")}, ${Date.now()}, ${actor.userId}, ${org}, ${action}, ${actor.userId}, ${id}, ${JSON.stringify(data)}`;

const writer = (db: CrmDb, org: string) =>
  async function write(actor: Actor, action: string, id: string, data: object, query: ReturnType<typeof sql>): Promise<OptionResult> {
    try {
      const [res] = await atomic(db, () => [query, { onlyIfPreviousChanged: 1 as const, query: audit(actor, org, action, id, data) }]);
      return (res as { meta: { changes: number } }).meta.changes > 0 ? { ok: true, id } : notFound;
    } catch (e) {
      // The name check before the write can miss: another save in between, or a non-ASCII capital SQLite's lower() keeps.
      if (/UNIQUE constraint failed/i.test(String((e as { cause?: unknown })?.cause ?? e))) return duplicate;
      throw e;
    }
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
      const { days, unit } = input;
      // Custom dates are picked once: there is no quantity.
      const maxCount = unit === "custom" ? 1 : input.maxCount;
      const label = input.label.trim();
      const [taken] = await db.all(sql`SELECT 1 FROM duration_packages WHERE organization_id = ${org} AND lower(label) = ${label.toLowerCase()} AND id <> ${input.id ?? ""} LIMIT 1`);
      if (taken) return duplicate;
      const daySets = [...new Set(input.daySets.map(setKey))].map((k) => k.split(","));
      const sets = JSON.stringify(daySets);
      const at = Date.now();
      const id = input.id ?? newId("dur");
      // One custom period each, checked in the write so two saves cannot both make one.
      const other = sql`EXISTS (SELECT 1 FROM duration_packages WHERE organization_id = ${org} AND unit = 'custom' AND id <> ${id})`;
      const free = unit === "custom" ? sql`NOT ${other}` : sql`1 = 1`;
      const res = await write(actor, input.id ? "period.update" : "period.create", id, { label, days, unit, daySets, maxCount }, input.id
        ? sql`UPDATE duration_packages SET label = ${label}, days = ${days}, unit = ${unit}, day_sets = ${sets}, max_count = ${maxCount}, updated_at = ${at}, updated_by = ${actor.userId}
            WHERE id = ${id} AND organization_id = ${org} AND ${free}`
        : sql`INSERT INTO duration_packages (id, created_at, created_by, updated_at, updated_by, organization_id, days, label, unit, day_sets, max_count, sort_order)
            SELECT ${id}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${days}, ${label}, ${unit}, ${sets}, ${maxCount},
              coalesce((SELECT max(sort_order) FROM duration_packages WHERE organization_id = ${org}), -1) + 1
            WHERE ${free}`);
      if (res.ok || unit !== "custom") return res;
      const [taken2] = await db.all(sql`SELECT 1 WHERE ${other}`);
      return taken2 ? { ok: false, code: "one_custom" } : res;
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
