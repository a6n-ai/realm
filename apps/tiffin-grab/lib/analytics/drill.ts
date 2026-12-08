/**
 * Links from a figure to the list behind it. Money is dated by capturedAt (else createdAt) in the app timezone, so
 * these build the list's epoch window for the same days.
 */

import type { AnalyticsScope } from "@/lib/analytics/scope-types";
import { rangeParams } from "@/lib/dates/range-params";

const PAYMENTS = "/dashboard/payments/all";
const ORDERS = "/dashboard/orders";
const INQUIRIES = "/dashboard/inquiries";

/** `org` is omitted when it adds nothing. A restricted scope with no orgs is "none", never empty (which would widen). */
function orgParam(scope: AnalyticsScope): string | null {
  if (scope.orgIds === "all") return null;
  const { visible } = scope;
  const sameAsVisible =
    visible !== "all" &&
    scope.orgIds.length === visible.length &&
    scope.orgIds.every((id) => visible.includes(id));
  if (sameAsVisible) return null;
  return scope.orgIds.length ? scope.orgIds.join(",") : "none";
}

function withScope(qs: URLSearchParams, scope: AnalyticsScope) {
  for (const [k, v] of Object.entries(rangeParams({ from: scope.fromMs, to: scope.toMs }, scope.tz, Date.now(), { exact: !scope.relative }))) qs.set(k, v);
  const org = orgParam(scope);
  if (org) qs.set("org", org);
}

const withQuery = (path: string, qs: URLSearchParams) => {
  const s = qs.toString();
  return s ? `${path}?${s}` : path;
};

/** Money tiles carry the scope's dates and franchise; the payments list is not guaranteed to match their totals. */
export function paymentsHref(
  scope: AnalyticsScope,
  opts: {
    statuses?: readonly string[];
    methods?: readonly string[];
    /** "money": date the list by when the money moved (capture), like the revenue tiles. */
    basis?: "money";
  } = {},
): string {
  const qs = new URLSearchParams();
  if (opts.basis) qs.set("basis", opts.basis);
  if (opts.statuses?.length) qs.set("status", opts.statuses.join(","));
  if (opts.methods?.length) qs.set("method", opts.methods.join(","));
  withScope(qs, scope);
  return withQuery(PAYMENTS, qs);
}

/**
 * The Status facet is single-value (a comma list matches nothing). Pure (no db) so client components can import this
 * file.
 */
export function ordersDrillHref(scope: AnalyticsScope, extra: { status?: string[] } = {}): string {
  if ((extra.status?.length ?? 0) > 1) throw new Error("Orders links carry at most one status");
  const qs = new URLSearchParams();
  withScope(qs, scope);
  if (extra.status?.length) qs.set("status", extra.status[0]);
  if (scope.plans.length) qs.set("plan", scope.plans.join(","));
  if (scope.mealSizes.length) qs.set("mealSize", scope.mealSizes.join(","));
  if (scope.zones.length) qs.set("zone", scope.zones.join(","));
  qs.set("view", "all");
  return `${ORDERS}?${qs}`;
}

/** Orders "Free tiffins" tab: orders created in the range, not the delivered-by-date count the tile shows. */
export function freeTiffinOrdersHref(scope: AnalyticsScope): string {
  const qs = new URLSearchParams({ view: "free" });
  withScope(qs, scope);
  return `${ORDERS}?${qs}`;
}

/** Coupon redemptions only; plan (catalog) discounts have no list of their own. */
export function discountLogsHref(scope: AnalyticsScope): string {
  const qs = new URLSearchParams();
  withScope(qs, scope);
  return `/dashboard/discounts/logs?${qs}`;
}

/** Carries date and franchise only; the inquiries list is not guaranteed to match lead tiles. */
export function inquiriesHref(
  scope: AnalyticsScope,
  params: { stage?: string; source?: string; owner?: string } = {},
): string {
  const qs = new URLSearchParams();
  withScope(qs, scope);
  if (params.stage) qs.set("stage", params.stage);
  if (params.source) qs.set("source", params.source);
  if (params.owner) qs.set("owner", params.owner);
  return withQuery(INQUIRIES, qs);
}
