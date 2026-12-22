import { atomic, newId } from "@foundry/database";
import { type SQL, sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";
import { DEFAULT_MOVE_WINDOW_DAYS } from "../orders/move-window";
import type { PauseLimits } from "../orders/pause-limits";
import { addDays, fromIso, startWindow, toIso } from "../plan-builder";
import { type BusinessRules, type CutoffChange, cutoffAtFor, dayNumbers, DEFAULT_RULES } from "../rules";
import type { CutoffChangeInput, HolidayInput, SaveGeneralInput } from "./schemas";
import { parseSupportHours, SUPPORT_HOURS_DEFAULT, type SupportHours } from "../tickets/hours";

export type General = Pick<BusinessRules, "timeZone" | "deliveryDays" | "cutoffHour">;
export type CutoffChangeRow = { id: string; fromDate: string; untilDate: string | null; hour: number };
export type HolidayRow = { id: string; date: string; name: string };
export type ChangeResult = { ok: true; id: string } | { ok: false; code: "bad_range" | "past" | "closed" | "not_found" | "ended"; open?: string };
export type HolidayResult = { ok: true; id: string } | { ok: false; code: "duplicate" | "not_found" };

export function createSettingsService(db: CrmDb, org: string, now: () => number = Date.now) {
  async function general(): Promise<General> {
    const [row] = await db.all<{ time_zone: string; delivery_days: string; cutoff_hour: number }>(
      sql`SELECT time_zone, delivery_days, cutoff_hour FROM app_settings WHERE organization_id = ${org}`,
    );
    if (!row) return { timeZone: DEFAULT_RULES.timeZone, deliveryDays: DEFAULT_RULES.deliveryDays, cutoffHour: DEFAULT_RULES.cutoffHour };
    return { timeZone: row.time_zone, deliveryDays: row.delivery_days.split(",").map(Number), cutoffHour: row.cutoff_hour };
  }

  /** What the date functions run on: the saved settings, or the defaults before anyone saves. */
  async function rules(): Promise<BusinessRules> {
    const [g, holidays, changes, periods] = await Promise.all([
      general(),
      db.all<{ date: string }>(sql`SELECT date FROM holidays WHERE organization_id = ${org} ORDER BY date`),
      db.all<{ from_date: string; until_date: string | null; hour: number; created_at: number }>(
        sql`SELECT from_date, until_date, hour, created_at FROM cutoff_changes WHERE organization_id = ${org} AND cancelled_at IS NULL`,
      ),
      db.all<{ day_sets: string }>(sql`SELECT day_sets FROM duration_packages WHERE organization_id = ${org} AND active = 1`),
    ]);
    const cutoffChanges: CutoffChange[] = changes.map((c) => ({ fromDate: c.from_date, untilDate: c.until_date, hour: c.hour, createdAt: c.created_at }));
    const days = dayNumbers(periods.flatMap((p) => (JSON.parse(p.day_sets) as string[][]).flat()));
    const delivery = days.length ? { deliveryDays: days, kitchenDays: g.deliveryDays } : {};
    return { ...g, ...delivery, holidays: holidays.map((h) => h.date), cutoffChanges };
  }

  /** Deliveries whose cutoff has not passed get the cutoff the new rules give them; a past day is never re-judged. */
  async function rebase(range: { fromDate: string; untilDate: string | null }, after: BusinessRules) {
    const open = await db.all<{ id: string; date: string }>(
      sql`SELECT id, date FROM deliveries WHERE organization_id = ${org} AND status <> 'cancelled' AND cutoff_at > ${now()}
        AND date >= ${range.fromDate} AND date <= ${range.untilDate ?? "9999-12-31"}`,
    );
    for (const d of open) {
      const cutoff = cutoffAtFor(d.date, after);
      // An earlier hour that is already behind us would close a day customers were told is open.
      if (cutoff <= now()) continue;
      await db.run(sql`UPDATE deliveries SET cutoff_at = ${cutoff}, updated_at = ${now()} WHERE id = ${d.id}`);
    }
  }

  async function pauseLimits(): Promise<PauseLimits> {
    const [row] = await db.all<PauseLimits>(sql`SELECT max_pauses AS maxPauses, max_pause_days AS maxPauseDays, max_pause_stretch AS maxPauseStretch
      FROM app_settings WHERE organization_id = ${org}`);
    return row ?? { maxPauses: null, maxPauseDays: null, maxPauseStretch: null };
  }

  async function moveWindowDays(): Promise<number> {
    const [row] = await db.all<{ days: number }>(sql`SELECT move_window_days AS days FROM app_settings WHERE organization_id = ${org}`);
    return row?.days ?? DEFAULT_MOVE_WINDOW_DAYS;
  }

  async function vatBps(): Promise<number> {
    const [row] = await db.all<{ vat_bps: number }>(sql`SELECT vat_bps FROM app_settings WHERE organization_id = ${org}`);
    return row?.vat_bps ?? 0;
  }

  async function supportHours(): Promise<SupportHours> {
    const [row] = await db.all<{ support_hours: string | null }>(sql`SELECT support_hours FROM app_settings WHERE organization_id = ${org}`);
    if (!row?.support_hours) return { ...SUPPORT_HOURS_DEFAULT, days: [...SUPPORT_HOURS_DEFAULT.days] };
    try {
      return parseSupportHours(typeof row.support_hours === "string" ? JSON.parse(row.support_hours) : row.support_hours);
    } catch {
      return { ...SUPPORT_HOURS_DEFAULT, days: [...SUPPORT_HOURS_DEFAULT.days] };
    }
  }

  /** The delivery time slots on offer, earliest first. Empty = orders carry no slot. */
  async function deliverySlots(): Promise<string[]> {
    const [row] = await db.all<{ delivery_slots: string | null }>(sql`SELECT delivery_slots FROM app_settings WHERE organization_id = ${org}`);
    return row?.delivery_slots ? (JSON.parse(row.delivery_slots) as string[]) : [];
  }

  return {
    general,
    rules,
    pauseLimits,
    moveWindowDays,
    vatBps,
    supportHours,

    async saveSupportHours(cfg: SupportHours, actor: Actor): Promise<void> {
      const at = now();
      const json = JSON.stringify(parseSupportHours(cfg));
      await db.run(sql`INSERT INTO app_settings (id, created_at, created_by, updated_at, updated_by, organization_id, time_zone, delivery_days, cutoff_hour, support_hours)
        VALUES (${newId("set")}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${DEFAULT_RULES.timeZone}, ${DEFAULT_RULES.deliveryDays.join(",")}, ${DEFAULT_RULES.cutoffHour}, ${json})
        ON CONFLICT (organization_id) DO UPDATE SET support_hours = excluded.support_hours, updated_at = excluded.updated_at, updated_by = excluded.updated_by`);
    },

    deliverySlots,

    async saveDeliverySlots(slots: string[], actor: Actor): Promise<void> {
      const at = now();
      await db.run(sql`INSERT INTO app_settings (id, created_at, created_by, updated_at, updated_by, organization_id, time_zone, delivery_days, cutoff_hour, delivery_slots)
        VALUES (${newId("set")}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${DEFAULT_RULES.timeZone}, ${DEFAULT_RULES.deliveryDays.join(",")}, ${DEFAULT_RULES.cutoffHour}, ${JSON.stringify(slots)})
        ON CONFLICT (organization_id) DO UPDATE SET delivery_slots = excluded.delivery_slots, updated_at = excluded.updated_at, updated_by = excluded.updated_by`);
    },

    async saveVat(bps: number, actor: Actor): Promise<void> {
      const at = now();
      await db.run(sql`INSERT INTO app_settings (id, created_at, created_by, updated_at, updated_by, organization_id, time_zone, delivery_days, cutoff_hour, vat_bps)
        VALUES (${newId("set")}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${DEFAULT_RULES.timeZone}, ${DEFAULT_RULES.deliveryDays.join(",")}, ${DEFAULT_RULES.cutoffHour}, ${bps})
        ON CONFLICT (organization_id) DO UPDATE SET vat_bps = excluded.vat_bps, updated_at = excluded.updated_at, updated_by = excluded.updated_by`);
    },

    async savePauseLimits({ maxPauses, maxPauseDays, maxPauseStretch }: PauseLimits, actor: Actor): Promise<void> {
      const at = now();
      // The first save of any setting makes the row, so the rest of it starts on the defaults.
      await db.run(sql`INSERT INTO app_settings (id, created_at, created_by, updated_at, updated_by, organization_id, time_zone, delivery_days, cutoff_hour, max_pauses, max_pause_days, max_pause_stretch)
        VALUES (${newId("set")}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${DEFAULT_RULES.timeZone}, ${DEFAULT_RULES.deliveryDays.join(",")}, ${DEFAULT_RULES.cutoffHour}, ${maxPauses}, ${maxPauseDays}, ${maxPauseStretch})
        ON CONFLICT (organization_id) DO UPDATE SET max_pauses = excluded.max_pauses, max_pause_days = excluded.max_pause_days,
          max_pause_stretch = excluded.max_pause_stretch, updated_at = excluded.updated_at, updated_by = excluded.updated_by`);
    },

    async saveMoveWindow(days: number, actor: Actor): Promise<void> {
      const at = now();
      await db.run(sql`INSERT INTO app_settings (id, created_at, created_by, updated_at, updated_by, organization_id, time_zone, delivery_days, cutoff_hour, move_window_days)
        VALUES (${newId("set")}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${DEFAULT_RULES.timeZone}, ${DEFAULT_RULES.deliveryDays.join(",")}, ${DEFAULT_RULES.cutoffHour}, ${days})
        ON CONFLICT (organization_id) DO UPDATE SET move_window_days = excluded.move_window_days, updated_at = excluded.updated_at, updated_by = excluded.updated_by`);
    },

    async saveGeneral(input: SaveGeneralInput, actor: Actor): Promise<void> {
      const at = now();
      const days = input.deliveryDays.join(",");
      await db.run(sql`INSERT INTO app_settings (id, created_at, created_by, updated_at, updated_by, organization_id, time_zone, delivery_days, cutoff_hour)
        VALUES (${newId("set")}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${input.timeZone}, ${days}, ${input.cutoffHour})
        ON CONFLICT (organization_id) DO UPDATE SET time_zone = excluded.time_zone, delivery_days = excluded.delivery_days,
          cutoff_hour = excluded.cutoff_hour, updated_at = excluded.updated_at, updated_by = excluded.updated_by`);
      await rebase({ fromDate: "0000-01-01", untilDate: null }, await rules());
    },

    /** Changes that still govern a delivery to come. */
    async listCutoffChanges(): Promise<CutoffChangeRow[]> {
      const today = toIso(startWindow(new Date(now()), await rules()).today);
      const rows = await db.all<{ id: string; from_date: string; until_date: string | null; hour: number }>(
        sql`SELECT id, from_date, until_date, hour FROM cutoff_changes WHERE organization_id = ${org} AND cancelled_at IS NULL
          AND (until_date IS NULL OR until_date > ${today}) ORDER BY from_date, created_at`,
      );
      return rows.map((r) => ({ id: r.id, fromDate: r.from_date, untilDate: r.until_date, hour: r.hour }));
    },

    async createCutoffChange(input: CutoffChangeInput, actor: Actor): Promise<ChangeResult> {
      const untilDate = input.untilDate ?? null;
      if (untilDate && untilDate < input.fromDate) return { ok: false, code: "bad_range" };
      const before = await rules();
      const today = toIso(startWindow(new Date(now()), before).today);
      if (input.fromDate < today) return { ok: false, code: "past" };
      // A date already past either cutoff (the old hour or the new one) cannot change hands without re-judging a closed day.
      const closed = (date: string) => cutoffAtFor(date, before) <= now() || cutoffAtFor(date, { ...before, cutoffHour: input.hour, cutoffChanges: [] }) <= now();
      if (closed(input.fromDate)) {
        let open = fromIso(input.fromDate);
        while (closed(toIso(open))) open = addDays(open, 1);
        return { ok: false, code: "closed", open: toIso(open) };
      }
      const id = newId("cut");
      const at = now();
      await db.run(sql`INSERT INTO cutoff_changes (id, created_at, created_by, updated_at, updated_by, organization_id, from_date, until_date, hour)
        VALUES (${id}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${input.fromDate}, ${untilDate}, ${input.hour})`);
      await rebase({ fromDate: input.fromDate, untilDate }, await rules());
      return { ok: true, id };
    },

    async cancelCutoffChange(id: string, actor: Actor): Promise<ChangeResult> {
      const [row] = await db.all<{ from_date: string; until_date: string | null }>(
        sql`SELECT from_date, until_date FROM cutoff_changes WHERE id = ${id} AND organization_id = ${org} AND cancelled_at IS NULL`,
      );
      if (!row) return { ok: false, code: "not_found" };
      const today = toIso(startWindow(new Date(now()), await rules()).today);
      if (row.until_date && row.until_date <= today) return { ok: false, code: "ended" };
      await db.run(sql`UPDATE cutoff_changes SET cancelled_at = ${now()}, updated_at = ${now()}, updated_by = ${actor.userId} WHERE id = ${id}`);
      await rebase({ fromDate: row.from_date, untilDate: row.until_date }, await rules());
      return { ok: true, id };
    },

    async listHolidays(): Promise<HolidayRow[]> {
      return db.all<HolidayRow>(sql`SELECT id, date, name FROM holidays WHERE organization_id = ${org} ORDER BY date`);
    },

    async addHoliday(input: HolidayInput, actor: Actor, moves?: (id: string) => Promise<SQL[]>): Promise<HolidayResult> {
      for (let attempt = 1; ; attempt++) {
        const [dup] = await db.all(sql`SELECT 1 FROM holidays WHERE organization_id = ${org} AND date = ${input.date}`);
        if (dup) return { ok: false, code: "duplicate" };
        const id = newId("hol");
        const at = now();
        const extra = moves ? await moves(id) : [];
        try {
          await atomic(db, () => [
            sql`INSERT INTO holidays (id, created_at, created_by, updated_at, updated_by, organization_id, date, name)
              VALUES (${id}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${input.date}, ${input.name})`,
            ...extra,
          ]);
          return { ok: true, id };
        } catch (err) {
          // Another closed day landed since the read and took the same date: read again.
          if (attempt === 3 || !/UNIQUE constraint failed: (holidays|deliveries)\./.test(String(err))) throw err;
        }
      }
    },

    async removeHoliday(id: string, moves?: () => Promise<SQL[]>): Promise<HolidayResult> {
      const [row] = await db.all(sql`SELECT 1 FROM holidays WHERE id = ${id} AND organization_id = ${org}`);
      if (!row) return { ok: false, code: "not_found" };
      const extra = moves ? await moves() : [];
      await atomic(db, () => [...extra, sql`DELETE FROM holidays WHERE id = ${id} AND organization_id = ${org}`]);
      return { ok: true, id };
    },
  };
}
