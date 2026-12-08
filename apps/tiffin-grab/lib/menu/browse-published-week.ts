import { comingWeekStartIso, thisWeekStartIso } from "@/lib/deliveries/schedule/delivery-dates";
import { foodCategoryRef, templateFor } from "@/lib/catalog/food-category-ref";
import { menuService } from "@/lib/menu/menu.service";

export type BrowsePublishedWeek = Awaited<ReturnType<typeof menuService.getPublishedWeek>>;
export type WeekScope = "this" | "next";

/**
 * Menu browsing only: this week's released week, else the coming one, never a past week.
 * Deliveries keep exact weekStart matching.
 */
export async function browsePublishedWeek(
  nowMs: number,
  timezone: string,
  want: WeekScope = "this",
  // The customer mode picks the category; other callers browse the Indian menu.
  foodCategory = "tiffin",
): Promise<{ week: BrowsePublishedWeek; scope: WeekScope; scopes: WeekScope[] } | { week: null; scope: null; scopes: [] }> {
  // An off category is set up by staff before launch; customers never browse it.
  const cat = (await foodCategoryRef()).find((c) => c.key === foodCategory);
  if (cat && !cat.active) return { week: null, scope: null, scopes: [] };
  const template = await templateFor(foodCategory);
  const [thisWeek, coming] = await Promise.all([
    menuService.getPublishedWeek(foodCategory, thisWeekStartIso(nowMs, timezone, template)),
    menuService.getPublishedWeek(foodCategory, comingWeekStartIso(nowMs, timezone, template)),
  ]);
  const scopes: WeekScope[] = [...(thisWeek ? ["this" as const] : []), ...(coming ? ["next" as const] : [])];
  if (coming && (want === "next" || !thisWeek)) return { week: coming, scope: "next", scopes };
  if (thisWeek) return { week: thisWeek, scope: "this", scopes };
  return { week: null, scope: null, scopes: [] };
}
