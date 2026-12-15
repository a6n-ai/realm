import type { PlanType } from "@/db/schema/enums";
import { RUNNING_OR_DONE, inOrderStatuses } from "@/lib/orders/status";

/** The renewable order that ends last: running plans lose to a queued one that ends later. With a template, only that template's orders count. */
export function pickRenewSource<T extends { status: string; trialLength: number | null; endDate: string | null; planType?: PlanType }>(
  rows: T[],
  template?: PlanType,
): T | null {
  const eligible = rows.filter((r) => inOrderStatuses(RUNNING_OR_DONE, r.status) && r.trialLength == null && (template == null || r.planType === template));
  eligible.sort((a, b) => (b.endDate ?? "").localeCompare(a.endDate ?? ""));
  return eligible[0] ?? null;
}
