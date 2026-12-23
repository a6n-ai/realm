import type { PromoPlacement } from "./schemas";

export type PromotionStatus = "live" | "scheduled" | "ended" | "off";

interface Windowed {
  active: boolean;
  startsOn: string | null;
  endsOn: string | null;
}

/** `today` is YYYY-MM-DD in the business timezone; both ends are whole days, inclusive. */
export function promotionStatus(p: Windowed, today: string): PromotionStatus {
  if (!p.active) return "off";
  if (p.startsOn && today < p.startsOn) return "scheduled";
  if (p.endsOn && today > p.endsOn) return "ended";
  return "live";
}

export function pickLive<T extends Windowed & { priority: number; updatedAt: number }>(rows: T[], today: string): T[] {
  return rows.filter((p) => promotionStatus(p, today) === "live").sort((a, b) => b.priority - a.priority || b.updatedAt - a.updatedAt);
}

export const hasPlacement = (p: { placements: readonly string[] }, placement: PromoPlacement) => p.placements.includes(placement);
