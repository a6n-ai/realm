import { chargedDays } from "./pause-charge";

export type PausePackage = { maxPauses: number | null; maxPauseDaysTotal: number | null; maxPauseStretchDays: number | null };
export type PauseDefaults = { defaultMaxPauses: number | null; defaultMaxPauseDaysTotal: number | null; defaultMaxPauseStretchDays: number | null };

export function combineLimits(pkg: Partial<PausePackage> | undefined, defs: Partial<PauseDefaults> | undefined) {
  const pick = (p?: number | null, d?: number | null) => (p ?? d ?? null);
  return {
    maxPauses: pick(pkg?.maxPauses, defs?.defaultMaxPauses),
    maxPauseDaysTotal: pick(pkg?.maxPauseDaysTotal, defs?.defaultMaxPauseDaysTotal),
    maxPauseStretchDays: pick(pkg?.maxPauseStretchDays, defs?.defaultMaxPauseStretchDays),
  };
}

export function summarizePauseUsage(
  rows: { fromDate: string; untilDate: string; resumedAt: Date | null; deliveryDates: string[] | null; releasedDates: string[] | null }[],
) {
  const daysUsed = rows.reduce((sum, r) => sum + chargedDays({ ...r, releasedDates: r.releasedDates ?? [] }), 0);
  return { count: rows.length, daysUsed, hasOpenPause: rows.some((r) => r.resumedAt == null) };
}
