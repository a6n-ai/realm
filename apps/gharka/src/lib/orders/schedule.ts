import { addDays, fromIso, isDeliveryDay, toIso } from "../plan-builder";
import { type BusinessRules, cutoffAtFor, DEFAULT_RULES } from "../rules";

/** The instant orders for `dateIso` close: that date's cutoff hour in the business timezone, the evening before. */
export const cutoffAt = (dateIso: string, rules: BusinessRules = DEFAULT_RULES) => cutoffAtFor(dateIso, rules);

/** `days` delivery dates from `startIso`. */
export function deliveryDates(startIso: string, days: number, rules: BusinessRules = DEFAULT_RULES): string[] {
  const out: string[] = [];
  for (let d = fromIso(startIso); out.length < days; d = addDays(d, 1)) if (isDeliveryDay(d, rules)) out.push(toIso(d));
  return out;
}

/** The first delivery day after `dateIso`: where a paused day's make-up goes. */
export function nextDeliveryAfter(dateIso: string, rules: BusinessRules = DEFAULT_RULES): string {
  let d = addDays(fromIso(dateIso), 1);
  while (!isDeliveryDay(d, rules)) d = addDays(d, 1);
  return toIso(d);
}
