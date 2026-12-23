import { getAppSettings } from "@/lib/wire/settings.d1";
import type { WithUrlDates } from "@/lib/dates/range-params";
import { explicitDates, fillDefaultMonth, type Dated } from "./default-month.pure";

export * from "./default-month.pure";

export async function withExplicitDates<T extends Dated>(sp: T): Promise<T> {
  const { timezone } = await getAppSettings();
  return explicitDates(sp, timezone);
}

export async function withDefaultMonth<T extends Dated>(sp: T): Promise<T> {
  const { timezone } = await getAppSettings();
  return fillDefaultMonth(sp, timezone);
}

/**
 * Dates for a searchable list. A text search spans all dates, so a match from
 * before the default month still shows; without one the list keeps its range.
 */
export async function withListDates<T extends Dated & { q?: string }>(sp: T): Promise<T> {
  if (sp.q?.trim()) return { ...sp, from: undefined, to: undefined, dateQs: undefined } satisfies WithUrlDates as T;
  return withDefaultMonth(sp);
}
