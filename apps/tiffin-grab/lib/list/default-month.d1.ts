import type { WithUrlDates } from "@/lib/dates/range-params";
import { explicitDates, fillDefaultMonth, type Dated } from "./default-month.pure";

export * from "./default-month.pure";

export const withExplicitDatesD1 = <T extends Dated>(sp: T, timezone: string): T => explicitDates(sp, timezone);

export const withDefaultMonthD1 = <T extends Dated>(sp: T, timezone: string, now = Date.now()): T => fillDefaultMonth(sp, timezone, now);

/** A text search spans all dates; without one the list keeps its range (default: the current business month). */
export function withListDatesD1<T extends Dated & { q?: string }>(sp: T, timezone: string, now = Date.now()): T {
  if (sp.q?.trim()) return { ...sp, from: undefined, to: undefined, dateQs: undefined } satisfies WithUrlDates as T;
  return fillDefaultMonth(sp, timezone, now);
}
