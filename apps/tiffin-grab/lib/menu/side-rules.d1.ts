import { eq } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import {
  sideKey,
  type SideItem as PureSideItem,
  type SideRule as PureSideRule,
  type SideRules as PureSideRules,
} from "@/lib/menu/side-rules.pure";

export type SideItem = PureSideItem<string>;
export type SideRule = PureSideRule<string>;
export type SideRules = PureSideRules<string>;

export {
  rolesAfterSwaps,
  rolesByCategory,
  sideKey,
  sideOptions,
  sideRulesForDay,
  type MealItemRole,
} from "@/lib/menu/side-rules.pure";

/** Standing rules, then each day's overrides on top, for one menu week. */
export async function loadSideRules(db: Db, weekId: string): Promise<Map<DayOfWeek | "*", SideRules>> {
  const cat = alias(s.dishCategories, "side_cat");
  const src = alias(s.dishCategories, "side_src");
  const [defaults, overrides] = await Promise.all([
    db.select({ category: cat.key, role: s.menuSideDefaults.role, source: src.key })
      .from(s.menuSideDefaults)
      .innerJoin(cat, eq(cat.id, s.menuSideDefaults.categoryId))
      .innerJoin(src, eq(src.id, s.menuSideDefaults.sourceCategoryId)),
    db.select({
      day: s.menuDaySides.dayOfWeek, category: cat.key, role: s.menuDaySides.role, source: src.key,
      dishId: s.dishes.id, dishName: s.dishes.name, dishPlanId: s.dishes.planId,
    })
      .from(s.menuDaySides)
      .innerJoin(cat, eq(cat.id, s.menuDaySides.categoryId))
      .leftJoin(src, eq(src.id, s.menuDaySides.sourceCategoryId))
      .leftJoin(s.dishes, eq(s.dishes.id, s.menuDaySides.dishId))
      .where(eq(s.menuDaySides.menuWeekId, weekId)),
  ]);
  const standing: SideRules = new Map(defaults.map((d) => [sideKey(d.category, d.role), { sourceCategory: d.source }]));
  const out = new Map<DayOfWeek | "*", SideRules>([["*", standing]]);
  for (const o of overrides) {
    const day = out.get(o.day) ?? new Map(standing);
    const rule: SideRule | null = o.source
      ? { sourceCategory: o.source }
      : o.dishId != null
        ? { dish: { slot: o.category, dishId: o.dishId, isDefault: true, name: o.dishName!, publicId: o.dishId, planId: o.dishPlanId! } }
        : null;
    if (rule) day.set(sideKey(o.category, o.role), rule);
    out.set(o.day, day);
  }
  return out;
}
