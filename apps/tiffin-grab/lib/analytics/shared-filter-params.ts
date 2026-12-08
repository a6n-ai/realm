/** No db/drizzle here: client components import it, and postgres must not reach the browser bundle. */

export const ANALYTICS_FILTER_PARAMS = ["from", "to", "range", "plan", "mealSize", "zone", "org"] as const;

export type AnalyticsSearchParams = Partial<Record<(typeof ANALYTICS_FILTER_PARAMS)[number], string>>;

export type AnalyticsFilterOptions = {
  plans: { value: string; label: string }[];
  mealSizes: { value: string; label: string; parent: string }[];
  zones: { value: string; label: string }[];
  orgs: { value: string; label: string }[];
  /** Ticket category / sub-category pairs that have rows in the visible orgs (complaints facets). */
  tickets: { category: string; subcategory?: string }[];
};

export function analyticsHref(path: string, sp: Partial<Record<string, string>>): string {
  const qs = new URLSearchParams();
  for (const key of ANALYTICS_FILTER_PARAMS) {
    const v = sp[key];
    if (v) qs.set(key, v);
  }
  const s = qs.toString();
  return s ? `${path}?${s}` : path;
}
