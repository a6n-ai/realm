// Per-function entry points: the package root loads every date-fns module (~2s per isolated test file).
import { differenceInCalendarDays } from "date-fns/differenceInCalendarDays";
import { parseISO } from "date-fns/parseISO";

export function spanDays(from: string, until: string): number {
  return differenceInCalendarDays(parseISO(until), parseISO(from)) + 1;
}

export function chargedDays(row: { fromDate: string; untilDate: string; deliveryDates: string[] | null; releasedDates: string[] }): number {
  if (row.deliveryDates == null) return spanDays(row.fromDate, row.untilDate);
  // Each refund cancels one charge: a Friday trip refunded on a partial resume can sit next to
  // Friday's own tiffin, still paused and charged again.
  const refunds = new Map<string, number>();
  for (const d of row.releasedDates) refunds.set(d, (refunds.get(d) ?? 0) + 1);
  return row.deliveryDates.filter((d) => {
    const n = refunds.get(d) ?? 0;
    if (n === 0) return true;
    refunds.set(d, n - 1);
    return false;
  }).length;
}
