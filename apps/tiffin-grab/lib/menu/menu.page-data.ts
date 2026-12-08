import { zonedDateIso } from "@foundry/commons";
import type { PlanType } from "@/db/schema/enums";
import { requestNow } from "@/lib/dates/request-now";
import { myDeliveries } from "@/lib/deliveries/customer-deliveries.service";
import { formatDateOnly } from "@/lib/format/datetime";
import { browsePublishedWeek } from "@/lib/menu/browse-published-week";
import { buildCustomerWeek, dietLegend, foldPicks, initialDay, planOf, popularSince, weekEnd } from "@/lib/menu/customer-week";
import { menuService } from "@/lib/menu/menu.service";
import { customerFoodCategory } from "@/lib/mode/customer-modes";
import { getAppSettings } from "@/lib/settings";

/** The customer's weekly menu for the given user; their delivery rows stay here, only the built days travel. */
export async function menuPageData(userId: bigint, weekParam: string | undefined, mode: PlanType) {
  const { timezone } = await getAppSettings();
  const now = requestNow();
  // Today is fixed here in the app timezone, so the client never reads the clock for it.
  const today = zonedDateIso(now, timezone);
  // The mode picks the template; the customer's own category within it picks the menu (a Jain customer sees Jain).
  const { week, scope, scopes } = await browsePublishedWeek(now, timezone, weekParam === "next" ? "next" : "this", await customerFoodCategory(userId, mode));
  if (!week) return { released: false as const };

  const [mine, picks] = await Promise.all([
    myDeliveries(userId, week.weekStart, weekEnd(week.weekStart), mode),
    menuService.dishPickCounts(popularSince(week.weekStart), mode).then(foldPicks),
  ]);
  const plan = planOf(mine);
  const days = buildCustomerWeek(week, mine, today, now, null, picks, week.ordering);
  return {
    released: true as const,
    weekStart: week.weekStart,
    scope,
    switchable: scopes.length > 1,
    range: `${formatDateOnly(week.weekStart, { mode: "short" })} to ${formatDateOnly(weekEnd(week.weekStart), { mode: "short" })}`,
    days,
    plan: plan ? { name: plan, days: buildCustomerWeek(week, mine, today, now, plan, picks, week.ordering) } : null,
    legend: dietLegend(week.items),
    initial: initialDay(days, today),
    today,
    wholeWeek: week.ordering === "quantity",
  };
}
