import { db } from "@/db/d1/client";
import { visible } from "@/lib/wire/viewer.d1";
import * as dc from "@/lib/menu/dish-categories.d1";
import * as menu from "@/lib/menu/menu.d1";
import * as sides from "@/lib/menu/menu-sides.service.d1";
import { configCache } from "@/lib/cache";
import { invalidateCatalogSnapshot } from "@/lib/catalog/load.d1";
import { d1CalendarDeps } from "@/lib/deliveries/calendar/deps.d1";
import { clearRemovedDishes } from "@/lib/deliveries/calendar/picks";
import { recordAuditD1 } from "@/lib/identity/audit.d1";
import { evictPublishedD1, menuPublicD1 } from "@/lib/menu/menu-public.d1";
import { sendMenuReminderForWeek as reminderWeekD1, sendMenuRemindersToCustomer as remindersCustomerD1 } from "@/lib/notifications/menu-reminder.d1";
import { appBaseUrl } from "@/lib/payments/stripe.d1";
import { currentUserId } from "@/lib/services/session-user.d1";
import { signalOutbox } from "@/lib/notifications/outbox-signal";
/** Menu admin readers with the same names and arguments as the Postgres services, bound to the Worker's D1 database. */
const releasedWeekCache = configCache("released-week");
const writeFx = async (): Promise<menu.MenuEffects> => {
  const actorId = await currentUserId();
  return {
    actorId,
    audit: (async (e: Parameters<NonNullable<menu.MenuEffects["audit"]>>[0]) => recordAuditD1(db, { ...e, createdBy: actorId })) as menu.MenuEffects["audit"],
    evictPublished: () => evictPublishedD1(db),
    evictReleased: () => releasedWeekCache.evictAll(),
    clearRemovedDishes: (weekId, dishIds) => clearRemovedDishes(db, weekId, dishIds, d1CalendarDeps(db)),
  };
};
export const menuService = {
  evictPublishedCache: () => evictPublishedD1(db),
  getPublishedWeek: (foodCategory: string, weekStart?: string, organizationId?: string | null) => menuPublicD1(db).getPublishedWeek(foodCategory, weekStart, organizationId),
  upsertWeek: async (input: { weekStart: string; foodCategory: string }) => menu.upsertWeek(db, input, await writeFx()),
  saveWeek: async (input: Parameters<typeof menu.saveWeek>[1]) => menu.saveWeek(db, input, await writeFx()),
  amendImpact: (input: Parameters<typeof menu.amendImpact>[1]) => menu.amendImpact(db, input),
  markReady: async (weekId: string) => menu.markReady(db, weekId, await writeFx()),
  backToDraft: async (weekId: string) => menu.backToDraft(db, weekId, await writeFx()),
  copyWeek: (input: { fromWeekId: string; toWeekId: string }) => menu.copyWeek(db, input),
  release: async (weekId: string) => {
    await menu.release(db, weekId, await writeFx());
    // A section's first release is what puts it on sale.
    await invalidateCatalogSnapshot();
  },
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
export const menuSidesService = {
  sideSlots: () => sides.sideSlots(db),
  daySides: (weekId: string) => sides.daySides(db, weekId),
  setDefault: async (input: Parameters<typeof sides.setDefault>[1]) => sides.setDefault(db, input, await currentUserId()),
  setDay: async (input: Parameters<typeof sides.setDay>[1]) => sides.setDay(db, input, await currentUserId()),
};
export type { DraftMenuItem } from "@/lib/menu/menu.d1";
export type { DaySideValue, SideRole } from "@/lib/menu/menu-sides.service.d1";
const reminderFx = () => ({ baseUrl: appBaseUrl(), signal: signalOutbox });
export const sendMenuReminderForWeek = async (weekId: string) => reminderWeekD1(db, { visible: await visible() }, weekId, reminderFx());
export const sendMenuRemindersToCustomer = async (userId: string) => remindersCustomerD1(db, { visible: await visible() }, userId, reminderFx());
