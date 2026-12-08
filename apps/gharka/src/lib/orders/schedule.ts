import { addDays, CUTOFF_HOUR, fromIso, isDeliveryDay, toIso } from "../plan-builder";

const HOUR = 3_600_000;
// Dubai is UTC+4 all year (no daylight saving), so the cut-off is a fixed offset from the date.
const DUBAI_OFFSET_H = 4;

/** The instant orders for `dateIso` close: CUTOFF_HOUR in Dubai the evening before. */
export const cutoffAt = (dateIso: string) => fromIso(dateIso).getTime() - (24 - CUTOFF_HOUR + DUBAI_OFFSET_H) * HOUR;

/** `days` delivery dates from `startIso`, Monday to Saturday. */
export function deliveryDates(startIso: string, days: number): string[] {
  const out: string[] = [];
  for (let d = fromIso(startIso); out.length < days; d = addDays(d, 1)) if (isDeliveryDay(d)) out.push(toIso(d));
  return out;
}

/** The first delivery day after `dateIso`: where a paused day's make-up goes. */
export function nextDeliveryAfter(dateIso: string): string {
  let d = addDays(fromIso(dateIso), 1);
  while (!isDeliveryDay(d)) d = addDays(d, 1);
  return toIso(d);
}
