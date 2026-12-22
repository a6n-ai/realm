import { formatDateOnly } from "@/lib/format/datetime";
import { buildCustomerWeek, dietLegend, initialDay, planOf, weekEnd } from "@/lib/menu/customer-week";
import type { WeekScope } from "@/lib/menu/browse-published-week.d1";

type Week = Parameters<typeof buildCustomerWeek>[0];
type Mine = Parameters<typeof buildCustomerWeek>[1];
type Picks = Parameters<typeof buildCustomerWeek>[5];

/** The released week as the customer sees it; their delivery rows stay on the server, only the built days travel. */
export function shapeCustomerMenu(i: { week: Week & { ordering?: "days" | "quantity" }; scope: WeekScope; scopes: WeekScope[]; mine: Mine; picks: Picks; today: string; now: number }) {
  const { week, scope, scopes, mine, picks, today, now } = i;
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
