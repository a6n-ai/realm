import { NotFoundError, ValidationError } from "@foundry/commons";
import { asc, eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { appTodayIso } from "@/lib/dates/today";
import { WEEK_DAYS, type DayOfWeek } from "@/db/schema/enums";
import { templateOf } from "@/lib/catalog/templates";
import { rebaseOpenCutoffStatements } from "@/lib/deliveries/cutoff-rebase.d1";
import { ConflictError } from "@/lib/errors";
import { commit, guard } from "@/lib/menu/batch.d1";
import { withLease } from "@/lib/orders/order-lock.d1";
import { announceCutoffChange, CUTOFF_LEASE, type CutoffEffects } from "./cutoff-changes.d1";
import { DAY_NAME } from "@/lib/dates/weekdays";
import { cutoffTime } from "@/lib/deliveries/view/cutoff";
import { getAppSettingsD1 } from "./settings.d1";
import type { CutoffRules } from "./cutoff-hour";

export type CategoryCutoff = { key: string; name: string; weekday: DayOfWeek | null; hour: number | null };

/** Categories that can close weekly: those ordered by meals a week, and any already set to it. */
export async function listCategoryCutoffs(db: Db): Promise<CategoryCutoff[]> {
  const rows = await db.select({ key: s.foodCategories.key, name: s.foodCategories.name, template: s.foodCategories.template, mealStyle: s.foodCategories.mealStyle, weekday: s.foodCategories.cutoffWeekday, hour: s.foodCategories.cutoffHour })
    .from(s.foodCategories).orderBy(asc(s.foodCategories.sortOrder), asc(s.foodCategories.name));
  return rows.filter((r) => r.weekday || templateOf(r).ordering === "quantity")
    .map((r) => ({ key: r.key, name: r.name, weekday: r.weekday, hour: r.hour }));
}

/** `weekday` null puts the category back on the daily cutoff. Open deliveries are re-stamped in the same batch; closed ones stay closed. `notify` (default on) emails the category's customers afterwards. */
export async function setCategoryCutoff(db: Db, input: { key: string; weekday: DayOfWeek | null; hour: number | null; notify?: boolean }, actorId: string | null, fx: CutoffEffects = {}): Promise<void> {
  const { key, weekday } = input;
  const hour = weekday ? input.hour : null;
  if (weekday && !WEEK_DAYS.includes(weekday)) throw new ValidationError("Pick a day of the week");
  if (weekday && (hour == null || !Number.isInteger(hour) || hour < 0 || hour > 23)) {
    throw new ValidationError("Cutoff hour must be an integer 0–23");
  }
  const lost = () => new ConflictError("Cutoff settings changed while saving. Try again.");
  const rules = await withLease(CUTOFF_LEASE, async (still, fence) => {
    const now = fx.now ?? Date.now();
    const [row] = await db.select({ id: s.foodCategories.id }).from(s.foodCategories).where(eq(s.foodCategories.key, key)).limit(1);
    if (!row) throw new NotFoundError("Food category not found");
    const current = await getAppSettingsD1(db, now);
    const { [key]: _old, ...others } = current.weeklyCutoffs;
    const after: CutoffRules = { ...current, weeklyCutoffs: weekday && hour != null ? { ...others, [key]: { weekday, hour } } : others };
    const rebase = await rebaseOpenCutoffStatements(db, after, { category: key, now });
    if (!(await still())) throw lost();
    await commit(db, [
      fence,
      guard("EXISTS (SELECT 1 FROM food_categories WHERE id = ?)", [row.id]),
      db.update(s.foodCategories).set({ cutoffWeekday: weekday, cutoffHour: hour, updatedBy: actorId, updatedAt: now } as never).where(eq(s.foodCategories.id, row.id)),
      ...rebase,
    ], lost);
    return after;
  });
  await fx.evict?.();
  if (input.notify === false) return;
  await announceCutoffChange(db, { fromDate: appTodayIso(rules.timezone, fx.now), untilDate: null }, rules, `cutoff_category:${key}:${fx.now ?? Date.now()}`, {
    newTime: weekday ? `${cutoffTime(hour!)} on ${DAY_NAME[weekday]}` : cutoffTime(rules.baseCutoffHour),
    fromDate: "",
    untilDate: "",
    outcome: weekday
      ? `Changes for a delivery week now close at ${cutoffTime(hour!)} on the ${DAY_NAME[weekday]} before it starts.`
      : `Changes close at ${cutoffTime(rules.baseCutoffHour)} the day before each delivery again.`,
  }, fx, key);
}
