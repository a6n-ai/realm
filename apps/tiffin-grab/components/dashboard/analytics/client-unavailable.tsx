import type { ReactNode } from "react";
import type { ScopeSearchParams } from "@/lib/analytics/metrics/scope";
import { analyticsScopeData } from "@/lib/analytics/pages/shell.page-data";
import { type AnalyticsScope } from "@/lib/analytics/scope-types";
import { ClientUnavailable } from "./client-alert";

export { ClientUnavailable };

/** The alert covers an `org` URL value the viewer cannot see. */
export async function scopeOrAlert(
  path: string,
  sp: ScopeSearchParams,
): Promise<{ scope: AnalyticsScope; alert: null } | { scope: null; alert: ReactNode }> {
  const resolved = await analyticsScopeData(path, sp);
  if ("scope" in resolved) return { scope: resolved.scope, alert: null };
  return { scope: null, alert: <ClientUnavailable href={resolved.unavailable.href} /> };
}
