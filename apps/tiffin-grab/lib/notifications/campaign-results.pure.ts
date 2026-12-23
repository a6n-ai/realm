import type { CampaignTotals } from "@relay/email";

export const DAY_S = 86_400;

/**
 * Never lower a count: campaigns sent before tagging (or counted by the old
 * per-event webhook) have webhook totals CloudWatch never saw.
 */
export function mergeCounts(current: Record<string, number>, fresh: CampaignTotals): Record<string, number> {
  const next = { ...current };
  for (const [k, v] of Object.entries(fresh)) next[k] = Math.max(current[k] ?? 0, v ?? 0);
  return next;
}
