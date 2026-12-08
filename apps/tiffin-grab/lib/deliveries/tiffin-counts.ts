// Pure tiffin math, no DB. A row is worth its `tiffinUnits` (not always persons: carried and moved tiffins add up).
// It counts as delivered only while `scheduled` AND confirmed (OptimoRoute success or an admin): the cutoff is not proof.

import { isCutoffPassed } from "@/lib/dates/cutoff";

export type DeliveryForCounts = {
  status: "scheduled" | "paused" | "skipped" | "cancelled";
  cutoffAt: number;
  makeupForDeliveryId: bigint | null;
  pooledAt: number | null;
  tiffinUnits: number;
  optimoCompletionStatus?: string | null;
};

export function deliveredTiffinCount(rows: DeliveryForCounts[]): number {
  let units = 0;
  for (const r of rows) {
    if (r.status !== "scheduled") continue;
    if (r.optimoCompletionStatus !== "success") continue;
    units += r.tiffinUnits;
  }
  return units;
}

/** Tiffins on a dated trip not yet confirmed (upcoming, or out today). remaining − this = tiffins with no date yet. */
export function scheduledTiffinCount(rows: (DeliveryForCounts & { mergedIntoDeliveryId?: bigint | null })[]): number {
  let units = 0;
  for (const r of rows) {
    if (r.status !== "scheduled" || r.optimoCompletionStatus === "success" || r.mergedIntoDeliveryId != null) continue;
    units += r.tiffinUnits;
  }
  return units;
}

export type DeliveryForOpenCount = {
  status: "scheduled" | "paused" | "skipped" | "cancelled";
  cutoffAt: number;
  tiffinUnits: number;
  complimentaryNote: string | null;
  mergedIntoDeliveryId: bigint | null;
};

// Paid tiffins the kitchen can still change. A scheduled trip past its cutoff is packed (or
// about to be), so its units are gone; a paused or skipped trip's tiffins come back on a later
// day and stay in. Deliberately the cutoff, not the OptimoRoute confirmation deliveredTiffinCount
// waits for: an unconfirmed trip past cutoff can no longer take an add-on either.
export function openTiffinCount(tiffinCount: number, rows: DeliveryForOpenCount[], nowMs: number): number {
  let locked = 0;
  for (const r of rows) {
    if (r.status !== "scheduled" || !isCutoffPassed(r.cutoffAt, nowMs)) continue;
    if (r.complimentaryNote != null || r.mergedIntoDeliveryId != null) continue;
    locked += r.tiffinUnits;
  }
  return Math.max(0, tiffinCount - locked);
}
