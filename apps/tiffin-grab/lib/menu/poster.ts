import { WEEK_DAYS, type DayOfWeek } from "../deliveries/schedule/delivery-days";
import type { Ordering } from "@/db/schema/enums";
import type { FileDetail } from "@foundry/storage/model";
import type { MealSlot } from "./meal-types";

/** Per 100 g, as staff enter it on the dish. Each value is null until measured. */
export type DishNutrition = { kcal: number | null; protein: string | null; carbs: string | null; fat: string | null; fibre: string | null };

export type PosterItem = {
  dayOfWeek: DayOfWeek;
  slot: string;
  dishName: string;
  position: number;
  image?: FileDetail | null;
  dishPublicId?: string;
  /** The plan this dish row belongs to (each dish is stored once per plan). */
  planName?: string;
  /** That plan's tag (plans.tag_label / tag_color), e.g. Veg in green; the customer menu marks dishes with it. */
  planLabel?: string | null;
  planColor?: string | null;
  nutrition?: DishNutrition | null;
  /** Per-meal calorie and allergen lines from the description (Health dishes). */
  facts?: string[];
};
export type RenderedGroup = { slotLabel: string | null; dishes: { name: string }[] };
export type RenderedColumn = { label: string; groups: RenderedGroup[] };

/**
 * Editing labels. The builder writes one row per real weekday — it must never collapse
 * Sat and Sun into one, because plans do deliver on both (orderDeliveryDays appends each
 * from includeSaturday/includeSunday) and every reader keys on the actual weekday. The
 * poster below is free to *display* the weekend as one column; storage is not.
 */

/** Display grouping for the printed/marketing poster only. Not an editing shape. */
export const DAY_COLUMNS: { label: string; days: DayOfWeek[] }[] = [
  { label: "Monday", days: ["mon"] },
  { label: "Tuesday", days: ["tue"] },
  { label: "Wednesday", days: ["wed"] },
  { label: "Thursday", days: ["thu"] },
  { label: "Friday", days: ["fri"] },
  { label: "Weekends", days: ["sat", "sun"] },
];

type DayColumn = { label: string; days: DayOfWeek[] };

// A meal plan picks from the whole week, so its menu has no days to show.
const WEEK_COLUMN: DayColumn = { label: "This week", days: [...WEEK_DAYS] };
export const posterColumns = (ordering: Ordering = "days"): DayColumn[] => (ordering === "quantity" ? [WEEK_COLUMN] : DAY_COLUMNS);

// A merged display column (Weekends) draws from two stored days, and the usual case is
// that both hold the same dishes — so list each name once. Without this, splitting the
// weekend into real sat/sun rows would print every weekend dish twice.
function uniqueByName(items: PosterItem[]): { name: string }[] {
  const seen = new Set<string>();
  return items.flatMap((i) => (seen.has(i.dishName) ? [] : (seen.add(i.dishName), [{ name: i.dishName }])));
}

function groupsForColumn(
  slots: MealSlot[],
  items: PosterItem[],
  col: DayColumn,
  emptyDays: "flat-placeholder" | "omit",
): RenderedGroup[] {
  const inCol = items.filter((i) => col.days.includes(i.dayOfWeek));
  const order = (a: PosterItem, b: PosterItem) =>
    col.days.indexOf(a.dayOfWeek) - col.days.indexOf(b.dayOfWeek) || a.position - b.position;
  const flat = slots.length <= 1;
  if (flat) {
    if (emptyDays === "omit" && inCol.length === 0) return [];
    return [{ slotLabel: null, dishes: uniqueByName(inCol.toSorted(order)) }];
  }
  // A category with nothing that day is omitted, not rendered empty: the public menu shows what is served.
  return slots.flatMap((s) => {
    const dishes = uniqueByName(inCol.filter((i) => i.slot === s.key).sort(order));
    return dishes.length ? [{ slotLabel: s.label, dishes }] : [];
  });
}

export function buildPosterColumns(slots: MealSlot[], items: PosterItem[], ordering: Ordering = "days"): RenderedColumn[] {
  return posterColumns(ordering).map((col) => ({
    label: col.label,
    groups: groupsForColumn(slots, items, col, "flat-placeholder"),
  }));
}

/** Null when no value is set, so an unmeasured dish shows nothing rather than a row of dashes. */
export function nutritionOf(n: DishNutrition): DishNutrition | null {
  const { kcal, protein, carbs, fat, fibre } = n;
  return [kcal, protein, carbs, fat, fibre].some((v) => v != null) ? { kcal, protein, carbs, fat, fibre } : null;
}

/** One line for a menu: "165 kcal · 6 g protein · 20 g carbs · 7 g fat · 3 g fibre per 100 g". Unset values are left out. */
export function formatNutrition(n: DishNutrition | null | undefined): string | null {
  if (!n) return null;
  const g = (v: string | null, label: string) => (v == null ? null : `${Number(v)} g ${label}`);
  const parts = [n.kcal == null ? null : `${n.kcal} kcal`, g(n.protein, "protein"), g(n.carbs, "carbs"), g(n.fat, "fat"), g(n.fibre, "fibre")].filter(Boolean);
  return parts.length ? `${parts.join(" · ")} per 100 g` : null;
}
