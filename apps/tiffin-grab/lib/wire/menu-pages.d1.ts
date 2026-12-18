import { db } from "@/db/d1/client";
import * as dc from "@/lib/menu/dish-categories.d1";
import * as menu from "@/lib/menu/menu.d1";
import * as sides from "@/lib/menu/menu-sides.service.d1";
/** Menu admin readers with the same names and arguments as the Postgres services, bound to the Worker's D1 database. */
export const menuService = {
  listWeekMenus: (foodCategory: string) => menu.listWeekMenus(db, foodCategory),
  weekWithItems: (weekId: string) => menu.weekWithItems(db, weekId),
  activeDishes: (foodCategory: string) => menu.activeDishes(db, foodCategory),
  activePlans: (foodCategory: string) => menu.activePlans(db, foodCategory),
  activeSizeItems: (foodCategory: string) => menu.activeSizeItems(db, foodCategory),
  releaseProblems: (weekId: string) => menu.releaseProblems(db, weekId),
  dishPublicIds: () => menu.dishPublicIds(db),
};
type PgSwapOpts = { exchangeOverrides?: { giveTu: number; receiveTu: number }[]; naturalFallback?: boolean; receivesMissing?: boolean; mealSizePublicId?: string | null; actorId?: string | null };
const swapOpts = ({ mealSizePublicId, ...o }: PgSwapOpts) => ({ ...o, mealSizeId: mealSizePublicId });
export const dishCategoriesService = {
  enabledCategories: () => dc.enabledCategories(db),
  addSwapPair: (from: string, to: string, planId?: string | null, opts: PgSwapOpts = {}) => dc.addSwapPair(db, from, to, planId, swapOpts(opts)),
  editSwapPair: (id: string, from: string, to: string, planId?: string | null, opts: PgSwapOpts = {}) => dc.editSwapPair(db, id, from, to, planId, swapOpts(opts)),
  removeSwapPair: (id: string) => dc.removeSwapPair(db, id),
};
export const menuSidesService = { sideSlots: () => sides.sideSlots(db), daySides: (weekId: string) => sides.daySides(db, weekId) };
