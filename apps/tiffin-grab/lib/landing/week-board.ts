import { formatDateOnly } from "@/lib/format/datetime";
import { dateTimeFormat } from "@foundry/commons/util/intl-format";
import type { MealSlot } from "@/lib/menu/meal-types";
import { WEEK_DAYS } from "@/lib/deliveries/schedule/delivery-days";
import { buildPosterColumns, posterColumns, type PosterItem } from "@/lib/menu/poster";
import type { Ordering } from "@/db/schema/enums";
import { popularThisWeek } from "@/lib/menu/customer-week";
import { addDaysIso } from "@foundry/commons/util/dates";

export const dateOf = (weekStart: string, offset: number) => formatDateOnly(addDaysIso(weekStart, offset), { mode: "short" });

// Each dish is listed once per plan; the plan suffix only doubles the list.
const plain = (name: string) => name.replace(/\s*\((?:Non-Veg|Veg)\)$/i, "");

export type BoardDay = { key: string; label: string; short: string; date: string; today: boolean; dishes: Record<string, string[]>; popular?: string[] };
export type BoardWeekend = { date: string; today: boolean; dishes: string[] };

/** The released week as Mon to Fri board columns with their dish-type rows; Sat and Sun come apart as one weekend line.
 *  `picks` (plain dish name to pick count, see foldPicks) marks each row's Popular veg and non-veg dish per day. */
export function buildWeekBoard(pub: { weekStart: string; slots: MealSlot[]; items: PosterItem[]; ordering?: Ordering }, timezone: string, picks: Record<string, number> = {}): { days: BoardDay[]; rows: string[]; weekend: BoardWeekend | null } {
  const todayIso = dateTimeFormat("en-CA", { timeZone: timezone }).format(new Date());
  const rows: string[] = [];
  const top = popularThisWeek(pub.items, picks);
  let weekend: BoardWeekend | null = null;
  const columns = posterColumns(pub.ordering);
  const wholeWeek = pub.ordering === "quantity";
  const days = buildPosterColumns(pub.slots, pub.items, pub.ordering).flatMap((col, i): BoardDay[] => {
    const keys = columns[i]!.days;
    const today = keys.map((k) => addDaysIso(pub.weekStart, WEEK_DAYS.indexOf(k))).includes(todayIso);
    if (keys.length > 1 && !wholeWeek) {
      const all = [...new Set(col.groups.flatMap((g) => g.dishes.map((d) => plain(d.name))))];
      if (all.length > 0) weekend = { date: `${dateOf(pub.weekStart, 5)} and ${dateOf(pub.weekStart, 6)}`, today, dishes: all };
      return [];
    }
    const dishes: Record<string, string[]> = {};
    const popular: string[] = [];
    for (const g of col.groups) {
      const names = [...new Set(g.dishes.map((d) => plain(d.name)))];
      if (names.length === 0) continue;
      const row = g.slotLabel ?? "Dishes";
      if (!rows.includes(row)) rows.push(row);
      dishes[row] = names;
      popular.push(...names.filter((n) => top.has(n)));
    }
    if (Object.keys(dishes).length === 0) return [];
    return [{ key: col.label, label: col.label, short: wholeWeek ? "Week" : col.label.slice(0, 3), date: dateOf(pub.weekStart, WEEK_DAYS.indexOf(keys[0]!)), today, dishes, popular }];
  });
  return { days, rows, weekend };
}
