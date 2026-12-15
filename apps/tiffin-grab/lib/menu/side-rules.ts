// A side item (meal_size_items.role side_1 / side_2) can take its default dish from another
// category on the day's menu, or from one fixed dish: "sabzi side_1 -> daal" packs the day's
// dal as the 8oz side of a 5 Item thali while the 12oz main stays the day's sabzi.
// menu_side_defaults is the standing rule; menu_day_sides overrides it for one menu day.
import { eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db/client";
import { dishCategories, dishes, menuDaySides, menuSideDefaults } from "@/db/schema";
import type { DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { sideKey, type SideRule, type SideRules } from "@/lib/menu/side-rules.pure";

export {
  rolesAfterSwaps,
  rolesByCategory,
  sideKey,
  sideOptions,
  sideRulesForDay,
  type MealItemRole,
  type SideRule,
  type SideRules,
} from "@/lib/menu/side-rules.pure";

/** Standing rules, then each day's overrides on top, for one menu week. */
export async function loadSideRules(weekId: bigint): Promise<Map<DayOfWeek | "*", SideRules>> {
  const cat = alias(dishCategories, "side_cat");
  const src = alias(dishCategories, "side_src");
  const [defaults, overrides] = await Promise.all([
    db.select({ category: cat.key, role: menuSideDefaults.role, source: src.key })
      .from(menuSideDefaults)
      .innerJoin(cat, eq(cat.id, menuSideDefaults.categoryId))
      .innerJoin(src, eq(src.id, menuSideDefaults.sourceCategoryId)),
    db.select({
      day: menuDaySides.dayOfWeek, category: cat.key, role: menuDaySides.role, source: src.key,
      dishId: dishes.id, dishName: dishes.name, dishPublicId: dishes.publicId, dishPlanId: dishes.planId,
    })
      .from(menuDaySides)
      .innerJoin(cat, eq(cat.id, menuDaySides.categoryId))
      .leftJoin(src, eq(src.id, menuDaySides.sourceCategoryId))
      .leftJoin(dishes, eq(dishes.id, menuDaySides.dishId))
      .where(eq(menuDaySides.menuWeekId, weekId)),
  ]);
  const standing: SideRules = new Map(defaults.map((d) => [sideKey(d.category, d.role), { sourceCategory: d.source }]));
  const out = new Map<DayOfWeek | "*", SideRules>([["*", standing]]);
  for (const o of overrides) {
    const day = out.get(o.day) ?? new Map(standing);
    const rule: SideRule | null = o.source
      ? { sourceCategory: o.source }
      : o.dishId != null
        ? { dish: { slot: o.category, dishId: o.dishId, isDefault: true, name: o.dishName!, publicId: o.dishPublicId!, planId: o.dishPlanId! } }
        : null;
    if (rule) day.set(sideKey(o.category, o.role), rule);
    out.set(o.day, day);
  }
  return out;
}
