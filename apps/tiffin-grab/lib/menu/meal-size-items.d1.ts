import { asc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { chunks } from "./batch.d1";

/** One composition row of a meal size, numeric and in the order the box is packed (sortOrder). */
export type MealSizeItem = {
  mealSizeId: string;
  category: string;
  tuAmount: number;
  maxTuAmount: number | null;
  sortOrder: number;
  planId: string;
  role: (typeof s.mealSizeItems.$inferSelect)["role"];
};

export async function loadMealSizeItems(db: Db, mealSizeIds: string | string[]): Promise<MealSizeItem[]> {
  const ids = [...new Set(Array.isArray(mealSizeIds) ? mealSizeIds : [mealSizeIds])];
  if (ids.length === 0) return [];
  const select = {
    mealSizeId: s.mealSizeItems.mealSizeId,
    category: s.mealSizeItems.category,
    tuAmount: s.mealSizeItems.tuAmount,
    maxTuAmount: s.mealSizeItems.maxTuAmount,
    sortOrder: s.mealSizeItems.sortOrder,
    planId: s.mealSizeItems.planId,
    role: s.mealSizeItems.role,
  };
  const order = [asc(s.mealSizeItems.sortOrder), asc(s.mealSizeItems.createdAt), sql`${s.mealSizeItems}.rowid`] as const;
  const rows = ids.length === 1
    ? await db.select(select).from(s.mealSizeItems).where(eq(s.mealSizeItems.mealSizeId, ids[0]!)).orderBy(...order)
    : (await Promise.all(chunks(ids).map((c) => db.select(select).from(s.mealSizeItems).where(inArray(s.mealSizeItems.mealSizeId, c)).orderBy(...order))))
        .flat()
        .sort((a, b) => a.sortOrder - b.sortOrder);
  return rows.map((r) => ({
    ...r,
    mealSizeId: r.mealSizeId!,
    tuAmount: Number(r.tuAmount),
    maxTuAmount: r.maxTuAmount == null ? null : Number(r.maxTuAmount),
  }));
}

export { tuSlotsByCategory } from "./composition-counts";
