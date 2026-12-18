import { toClientCatalog } from "@/lib/catalog/types";
import { dropOffCatalog } from "@/lib/catalog/drop-off";
import { addressService } from "@/lib/services/addresses.service";
import { dropOffsFor } from "@/lib/deliveries/address-drop-off.service";
import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";
import { zonedDateIso } from "@foundry/commons";
import { buildPlanContext, toCalendarInputs, type PlanView, dropOffCategory } from "@/lib/deliveries/view/adapter";
import { categoryPortionSlotsForMealSize, categoryPortionsForMealSize } from "@/lib/catalog/category-portions";
import { portionsAfterSwaps } from "@/lib/menu/eating-day-portions";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { buildTrips, type Trip } from "@/lib/deliveries/view";
import { defaultWeek, parseWeekParam, splitAgenda, weekStartOn, type Agenda } from "@/lib/deliveries/view/week";
import { getAppSettings } from "@/lib/wire/settings.d1";
import {
  makeupSourceIdsForOrder,
  myAgendaDots,
  myCalendar,
  myDeliveries,
  myPausePanel,
  mySubscriptionWindows,
  myTiffinCounts,
  type Subscription,
} from "@/lib/deliveries/customer-deliveries.service";
import { dishCategoriesService } from "@/lib/menu/dish-categories.service";
import { holidayNamesForUser } from "@/lib/deliveries/holidays.service";
import { addDaysIso } from "@foundry/commons/util/dates";

export type OrderWeek = {
  plan: PlanView;
  trips: Trip[];
  agenda: Agenda;
  weekStart: string;
  firstWeek: string;
  lastWeek: string;
  now: number;
};

/**
 * Staff view of ONE order in the same week/eating-day model the customer hub uses.
 * `userId` is the order's owner: every myX read is owner-scoped, staff pass the owner's id.
 * Returns null when the order has no deliveries to show.
 */
export async function loadOrderWeek(userId: bigint, sub: Subscription, weekParam: string | undefined): Promise<OrderWeek | null> {
  const { timezone, cutoffHour } = await getAppSettings();
  const now = Date.now();
  const today = zonedDateIso(now, timezone);
  const window = (await mySubscriptionWindows(userId, today))[sub.publicId];
  if (!window) return null;

  const sunday = sub.sundayWeek === true;
  const firstWeek = weekStartOn(window.first, sunday);
  const lastWeek = weekStartOn(window.last, sunday);
  const all = await myAgendaDots(userId, addDaysIso(firstWeek, -3), addDaysIso(lastWeek, 13));
  const { agenda, otherPlanDays } = splitAgenda(all, sub.publicId, window.first, sub.foodCategory);
  const requested = parseWeekParam(weekParam, sunday) ?? defaultWeek(today, window.first, sunday);
  const weekStart = requested < firstWeek ? firstWeek : requested > lastWeek ? lastWeek : requested;
  const from = addDaysIso(weekStart, -3);
  const until = addDaysIso(weekStart, 6);

  const [rows, catalog, days, counts, pause, makeupSources, categoryRows, swapCategories, holidays] = await Promise.all([
    myDeliveries(userId, from, until),
    loadCatalogSnapshot(),
    myCalendar(userId, sub.publicId, { from, until }),
    myTiffinCounts(userId, sub.publicId),
    myPausePanel(userId, sub.publicId),
    makeupSourceIdsForOrder(sub.publicId),
    dishCategoriesService.forFoodCategory(sub.foodCategory),
    dishCategoriesService.swapCategoriesForMealSize(sub.mealSizeId),
    holidayNamesForUser(userId, today),
  ]);
  const categoryLabels = Object.fromEntries(categoryRows.map((r) => [r.key, r.label]));
  const ctx = buildPlanContext({ counts, cutoffHour, timezone, startDate: window.first, holidays, otherPlanDays });
  const savedAddresses = await addressService.list({ userId, orgId: await resolveRequestOrg() });
  const plan: PlanView = {
    orderId: sub.publicId,
    sub,
    counts,
    ctx,
    pause,
    // Staff move the start from the order page's own control.
    startChange: null,
    today,
    days,
    categoryLabels,
    categoryPortions: categoryPortionsForMealSize(catalog.mealSizes, sub.mealSizeId),
    categoryPortionSlots: categoryPortionSlotsForMealSize(catalog.mealSizes, sub.mealSizeId, sub.addons),
    portionsByDate: await portionsAfterSwaps(sub.publicId, days),
    swapCategories: Object.fromEntries(swapCategories),
    savedAddresses,
    addressDropOffs: await dropOffsFor(savedAddresses.map((a) => a.publicId)),
    dropOff: dropOffCatalog(toClientCatalog(catalog).deliveryCharges, catalog.waivers, dropOffCategory(sub)),
  };
  const inputs = toCalendarInputs({ days, rows: rows.filter((r) => r.orderPublicId === sub.publicId), makeupSources, categoryLabels, swapCategories: Object.fromEntries(swapCategories) });
  return { plan, trips: buildTrips(inputs, now, ctx, sub.publicId), agenda, weekStart, firstWeek, lastWeek, now };
}
