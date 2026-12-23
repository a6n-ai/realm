import type { LostReason } from "@/lib/inquiries/lost-reason";
import { effectiveTrackStatus, isClosedTrack, type TrackActivityType, type TrackStatus } from "@/lib/renewals/status";
import type { PlanFact } from "./renewal-facts.pure";

export type TrackRow = {
  status: TrackStatus | null;
  source: "staff" | "auto" | null;
  lostReason: LostReason | null;
  nextFollowUpAt: number | null;
  /** When the newest later plan was booked (epoch ms), or null: an auto status's timeline entry. */
  laterBookedAt: number | null;
};

export type TrackActivity = {
  publicId: string;
  type: TrackActivityType;
  note: string | null;
  outcome: string | null;
  fromStatus: TrackStatus | null;
  toStatus: TrackStatus | null;
  nextFollowUpAt: number | null;
  createdAt: number;
  actor: { label: string; kind: "system" | "staff" };
};

export function trackType(type: string): TrackActivityType {
  return type === "stage_change" ? "status_change" : (type as TrackActivityType);
}

export function trackRowsFromFacts<Id extends string | bigint>(
  orderPublicIds: readonly string[],
  facts: readonly PlanFact<Id>[],
): Map<string, TrackRow> {
  const out = new Map<string, TrackRow>();
  if (!orderPublicIds.length) return out;
  const wanted = new Set(orderPublicIds);
  for (const f of facts) {
    if (!wanted.has(f.orderPublicId)) continue;
    const { source } = effectiveTrackStatus({
      staff: f.trackStaff,
      staffSetAt: f.trackStaffSetAt,
      staffSource: f.trackStaffSource,
      computed: f.renewal,
      laterBookedAt: f.laterBookedAtLatest,
    });
    out.set(f.orderPublicId, {
      status: f.track,
      source,
      lostReason: f.track === "not_renewed" ? f.trackLostReason : null,
      nextFollowUpAt: isClosedTrack(f.track) ? null : f.trackFollowUpAt,
      laterBookedAt: f.laterBookedAtLatest,
    });
  }
  return out;
}
