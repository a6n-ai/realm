import type { CalendarDay, ResolvedMeal, Subscription } from "@/lib/deliveries/customer-deliveries.service.d1";

// The browser reads public ids and names only, so both keep their type for the components that draw them.
const publicMeal = (meal: ResolvedMeal) => meal.map((c) => ({ ...c, picks: c.picks.map(({ dishId: _dishId, ...pick }) => pick) }));

/** A calendar day without the internal dish ids, in its own meal and in every carried day's. */
export function publicDay(day: CalendarDay): CalendarDay {
  return {
    ...day,
    meal: day.meal && publicMeal(day.meal),
    carriedMeals: day.carriedMeals && Object.fromEntries(Object.entries(day.carriedMeals).map(([date, meal]) => [date, publicMeal(meal)])),
  } as CalendarDay;
}

export function publicSubscription(sub: Subscription): Subscription {
  const { zoneId: _zoneId, mealSizeId: _mealSizeId, ...rest } = sub;
  return rest as Subscription;
}
