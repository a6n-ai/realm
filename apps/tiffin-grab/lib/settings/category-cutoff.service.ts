import "server-only";
import { NotFoundError, ValidationError } from "@foundry/commons";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { foodCategories } from "@/db/schema";
import { WEEK_DAYS, type DayOfWeek } from "@/db/schema/enums";
import { TEMPLATES } from "@/lib/catalog/templates";
import { appTodayIso } from "@/lib/dates/today";
import { rebaseOpenCutoffs } from "@/lib/deliveries/cutoff-rebase";
import { cutoffTime } from "@/lib/deliveries/view/cutoff";
import { DAY_NAME } from "@/lib/dates/weekdays";
import { announce } from "./cutoff-changes.service";
import { readCutoffSettings, settingsCache } from "@/lib/settings";

export type CategoryCutoff = { key: string; name: string; weekday: DayOfWeek | null; hour: number | null };

/** Categories that can close weekly: those ordered by meals a week, and any already set to it. */
export async function listCategoryCutoffs(): Promise<CategoryCutoff[]> {
  const rows = await db.select({ key: foodCategories.key, name: foodCategories.name, template: foodCategories.template, weekday: foodCategories.cutoffWeekday, hour: foodCategories.cutoffHour })
    .from(foodCategories).orderBy(asc(foodCategories.sortOrder), asc(foodCategories.name));
  return rows.filter((r) => r.weekday || TEMPLATES[r.template].ordering === "quantity")
    .map((r) => ({ key: r.key, name: r.name, weekday: r.weekday, hour: r.hour }));
}

/** `weekday` null puts the category back on the daily cutoff. Open deliveries are re-stamped; closed ones stay closed. `notify` (default on) emails the category's customers. */
export async function setCategoryCutoff(input: { key: string; weekday: DayOfWeek | null; hour: number | null; notify?: boolean }, actorId: bigint | null): Promise<void> {
  const { key, weekday } = input;
  const hour = weekday ? input.hour : null;
  if (weekday && !WEEK_DAYS.includes(weekday)) throw new ValidationError("Pick a day of the week");
  if (weekday && (hour == null || !Number.isInteger(hour) || hour < 0 || hour > 23)) {
    throw new ValidationError("Cutoff hour must be an integer 0–23");
  }
  await db.transaction(async (tx) => {
    const [row] = await tx.update(foodCategories).set({ cutoffWeekday: weekday, cutoffHour: hour, updatedBy: actorId })
      .where(eq(foodCategories.key, key)).returning({ key: foodCategories.key });
    if (!row) throw new NotFoundError("Food category not found");
    const after = await readCutoffSettings(tx);
    await rebaseOpenCutoffs(after, undefined, tx, key);
    if (input.notify === false) return;
    const time = weekday ? `${cutoffTime(hour!)} on ${DAY_NAME[weekday]}` : cutoffTime(after.baseCutoffHour);
    await announce(tx, { fromDate: appTodayIso(after.timezone), untilDate: null }, after, `cutoff_category:${key}:${Date.now()}`, {
      newTime: time,
      fromDate: "",
      untilDate: "",
      outcome: weekday
        ? `Changes for a delivery week now close at ${cutoffTime(hour!)} on the ${DAY_NAME[weekday]} before it starts.`
        : `Changes close at ${cutoffTime(after.baseCutoffHour)} the day before each delivery again.`,
    }, key);
  });
  await settingsCache.evictAll();
}
