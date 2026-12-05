import { addDaysIso, mondayIndex } from "@foundry/commons/util/dates";
import { WEEK_DAYS, type DayOfWeek, type PlanType } from "@/db/schema/enums";
import { TEMPLATES } from "@/lib/catalog/templates";

/** Menu week start containing `dateIso`: Monday for `tiffin`, Sunday for `healthy`. */
export function weekStartFor(dateIso: string, planType: PlanType = "tiffin"): string {
  const back = TEMPLATES[planType].weekStartDay === "sun" ? (mondayIndex(dateIso) + 1) % 7 : mondayIndex(dateIso);
  return addDaysIso(dateIso, -back);
}

/** The date of `day` inside the week starting at `weekStart` (a Monday or Sunday). */
export function dateInWeek(weekStart: string, day: DayOfWeek): string {
  const offset = (WEEK_DAYS.indexOf(day) - mondayIndex(weekStart) + 7) % 7;
  return addDaysIso(weekStart, offset);
}
