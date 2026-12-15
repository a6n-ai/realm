import type { Visible } from "@/lib/tenant/org-scope";
import { currentMonthEpochRange, list } from "@/lib/dates/epoch-window";
import { parseRangeParams } from "@/lib/dates/range-params";
import type { AnalyticsScope } from "@/lib/analytics/scope-types";

export { DATE_BASIS_LABEL } from "@/lib/analytics/scope-types";

export type ScopeSearchParams = Record<string, string | undefined>;

const EXTRA_PARAMS = ["method", "category", "subcategory", "status", "priority"];

/** Visible orgs narrowed by the `org` URL value. A value outside the visible set yields [] (never widens). */
export function intersectOrgs(visible: Visible, requested: string[]): Visible {
  if (requested.length === 0) return visible;
  if (visible === "all") return requested;
  return requested.filter((id) => visible.includes(id));
}

export function buildAnalyticsScope(
  sp: ScopeSearchParams,
  visible: Visible,
  tz: string,
  now = Date.now(),
): AnalyticsScope {
  const month = currentMonthEpochRange(tz, now);
  const range = parseRangeParams(sp, tz, now);
  const extra: Record<string, string[]> = {};
  for (const key of EXTRA_PARAMS) {
    const values = list(sp[key]);
    if (values.length) extra[key] = values;
  }
  return {
    orgIds: intersectOrgs(visible, list(sp.org)),
    visible,
    fromMs: range.from ?? month.from,
    toMs: range.to ?? month.to,
    tz,
    relative: range.preset != null || (range.from == null && range.to == null),
    plans: list(sp.plan),
    mealSizes: list(sp.mealSize),
    zones: list(sp.zone),
    extra,
  };
}

export class NoClientAccessError extends Error {
  constructor(readonly reason: "no_visible_orgs" | "org_not_visible") {
    super(reason === "no_visible_orgs" ? "No client access" : "Client not visible to this user");
    this.name = "NoClientAccessError";
  }
}

export const noOrgs = (scope: Pick<AnalyticsScope, "orgIds">) => scope.orgIds !== "all" && scope.orgIds.length === 0;
