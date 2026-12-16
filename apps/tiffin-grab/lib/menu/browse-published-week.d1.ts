import type { Db } from "@/db/d1/client";
import { foodCategoryRef, templateFor } from "@/lib/catalog/food-category-ref.d1";
import { comingWeekStartIso, thisWeekStartIso } from "@/lib/deliveries/schedule/delivery-dates";
import { menuPublicD1 } from "@/lib/menu/menu-public.d1";
import type { WeekScope } from "@/lib/menu/browse-published-week";

type Week = Awaited<ReturnType<ReturnType<typeof menuPublicD1>["getPublishedWeek"]>>;

/** Menu browsing only: this week's released week, else the coming one, never a past week. Deliveries keep exact weekStart matching. */
export async function browsePublishedWeekD1(
  db: Db,
  nowMs: number,
  timezone: string,
  want: WeekScope = "this",
  foodCategory = "tiffin",
): Promise<{ week: NonNullable<Week>; scope: WeekScope; scopes: WeekScope[] } | { week: null; scope: null; scopes: [] }> {
  // An off category is set up by staff before launch; customers never browse it.
  const cat = (await foodCategoryRef(db)).find((c) => c.key === foodCategory);
  if (cat && !cat.active) return { week: null, scope: null, scopes: [] };
  const template = await templateFor(db, foodCategory);
  const menu = menuPublicD1(db);
  const [thisWeek, coming] = await Promise.all([
    menu.getPublishedWeek(foodCategory, thisWeekStartIso(nowMs, timezone, template)),
    menu.getPublishedWeek(foodCategory, comingWeekStartIso(nowMs, timezone, template)),
  ]);
  const scopes: WeekScope[] = [...(thisWeek ? ["this" as const] : []), ...(coming ? ["next" as const] : [])];
  if (coming && (want === "next" || !thisWeek)) return { week: coming, scope: "next", scopes };
  if (thisWeek) return { week: thisWeek, scope: "this", scopes };
  return { week: null, scope: null, scopes: [] };
}
