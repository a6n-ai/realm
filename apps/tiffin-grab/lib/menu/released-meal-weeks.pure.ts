import type { ReleasedMealWeek } from "@/lib/health-form/meal-form";
import { dishFactLines, healthDishPhoto, parseDishDescription, type MealNutrition } from "@/lib/landing/health-dishes.pure";

export type ReleasedItem = { menuWeekId: string | number | bigint; publicId: string; name: string; planKey: string; description: string | null; image: { url?: string } | null } & MealNutrition;

/** Each released week with its active dishes in menu order, a dish listed once per week. */
export function assembleReleasedWeeks(weeks: { id: string | number | bigint; weekStart: string }[], items: ReleasedItem[]): ReleasedMealWeek[] {
  return weeks.map((w) => {
    const seen = new Set<string>();
    const list = items.filter((i) => i.menuWeekId === w.id && !seen.has(i.publicId) && seen.add(i.publicId));
    return {
      weekStart: w.weekStart,
      dishes: list.map(({ publicId, name, planKey, description, image, menuWeekId: _w, ...fields }) => ({ publicId, name, planKey, photo: healthDishPhoto(image, name), blurb: parseDishDescription(description).blurb, facts: dishFactLines(description, fields) })),
    };
  });
}
