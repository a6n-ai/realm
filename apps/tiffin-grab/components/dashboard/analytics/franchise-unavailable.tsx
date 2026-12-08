import type { ReactNode } from "react";
import type { ScopeSearchParams } from "@/lib/analytics/metrics/scope";
import { analyticsScopeData } from "@/lib/analytics/pages/shell.page-data";
import { type AnalyticsScope } from "@/lib/analytics/scope-types";
import { FranchiseUnavailable } from "./franchise-alert";

export { FranchiseUnavailable };

/** The scope, or the alert to render in its place when the `org` URL value is not one the viewer can see. */
export async function scopeOrAlert(
  path: string,
  sp: ScopeSearchParams,
): Promise<{ scope: AnalyticsScope; alert: null } | { scope: null; alert: ReactNode }> {
  const resolved = await analyticsScopeData(path, sp);
  if ("scope" in resolved) return { scope: resolved.scope, alert: null };
  return { scope: null, alert: <FranchiseUnavailable href={resolved.unavailable.href} /> };
}
