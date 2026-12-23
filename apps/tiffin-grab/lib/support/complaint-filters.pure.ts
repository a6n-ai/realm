import { type AnalyticsScope } from "@/lib/analytics/scope-types";
import { rangeParams } from "@/lib/dates/range-params";
import { STATUS_OPTIONS as TICKET_STATUS_OPTIONS } from "./ticket-status";
import { isTicketCategory, TICKET_CATEGORIES, type TicketCategoryValue } from "./ticket-taxonomy";

/**
 * Complaint analytics and the ticket queue read the same query parameters, so every chart links to the tickets behind
 * it. Change a name at both ends.
 */
export const COMPLAINT_PARAMS = [
  "from", "to", "range", "category", "subcategory", "status", "priority", "plan", "mealSize", "zone",
] as const;

export type ComplaintSearchParams = Partial<Record<(typeof COMPLAINT_PARAMS)[number], string>>;

export type ComplaintFilters = {
  from?: number;
  to?: number;
  /** Business timezone: when set, links write the window as `range`/ISO dates instead of epoch ms. */
  tz?: string;
  categories: string[];
  subcategories: string[];
  statuses: string[];
  priorities: string[];
  plans: string[];
  mealSizes: string[];
  zones: string[];
};

/**
 * Feedback & Suggestions is not a complaint: it shows in the category breakdown but not in the complaint headline
 * metrics.
 */
export const NON_COMPLAINT_CATEGORIES = ["feedback"] as const;

export const COMPLAINT_CATEGORIES: TicketCategoryValue[] = TICKET_CATEGORIES.filter(
  (c) => !(NON_COMPLAINT_CATEGORIES as readonly string[]).includes(c),
);

/** Linked-order attribution is optional, so plan/zone views need a visible bucket. */
export const NOT_LINKED = "__not_linked__";

const list = (raw: string | undefined): string[] =>
  (raw ?? "").split(",").map((s) => s.trim()).filter(Boolean);

const num = (raw: string | undefined): number | undefined => {
  const n = Number(raw);
  return raw && Number.isFinite(n) ? n : undefined;
};

export function parseComplaintFilters(sp: ComplaintSearchParams): ComplaintFilters {
  return {
    from: num(sp.from),
    to: num(sp.to),
    categories: list(sp.category).filter((c) => isTicketCategory(c)),
    subcategories: list(sp.subcategory),
    statuses: list(sp.status),
    priorities: list(sp.priority),
    plans: list(sp.plan),
    mealSizes: list(sp.mealSize),
    zones: list(sp.zone),
  };
}

export function scopeToComplaintFilters(scope: AnalyticsScope): ComplaintFilters {
  return {
    from: scope.fromMs,
    to: scope.toMs,
    tz: scope.tz,
    categories: (scope.extra.category ?? []).filter((c) => isTicketCategory(c)),
    subcategories: scope.extra.subcategory ?? [],
    statuses: scope.extra.status ?? [],
    priorities: scope.extra.priority ?? [],
    plans: scope.plans,
    mealSizes: scope.mealSizes,
    zones: scope.zones,
  };
}

export function complaintHref(base: string, filters: Partial<ComplaintFilters> & { [k: string]: unknown }): string {
  const qs = new URLSearchParams();
  const put = (key: string, value: string[] | undefined) => {
    if (value && value.length) qs.set(key, value.join(","));
  };
  const dates = filters.tz
    ? rangeParams({ from: filters.from, to: filters.to }, filters.tz, Date.now(), { exact: true })
    : { ...(filters.from != null && { from: String(filters.from) }), ...(filters.to != null && { to: String(filters.to) }) };
  for (const [k, v] of Object.entries(dates)) qs.set(k, v);
  put("category", filters.categories);
  put("subcategory", filters.subcategories);
  put("status", filters.statuses);
  put("priority", filters.priorities);
  put("plan", filters.plans);
  put("mealSize", filters.mealSizes);
  put("zone", filters.zones);
  const s = qs.toString();
  return s ? `${base}?${s}` : base;
}

export const STATUS_OPTIONS = [
  { value: "new", label: "New" },
  ...TICKET_STATUS_OPTIONS,
];
