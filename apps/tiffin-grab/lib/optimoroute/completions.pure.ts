export type CompletionOutcome = {
  deliveryPublicId: string;
  customerName: string;
  /** What OptimoRoute actually said — "success" | "failed" | "scheduled" (never attempted) | null (no data at all). */
  optimoStatus: string | null;
  /** What we did about it — "confirmed" for a success, "skipped" for an OptimoRoute failure. */
  action: "confirmed" | "skipped" | "skip_failed";
  skipError?: string;
  tiffinUnits: number;
  coverage: string | null;
};

export type CompletionAmbiguous = {
  phone: string;
  deliveryPublicId: string;
  candidateCount: number;
};

export type PullCompletionsResult = {
  date: string;
  outcomes: CompletionOutcome[];
  /** One of our deliveries' phone matched more than one OptimoRoute stop for the date — never guessed. */
  ambiguous: CompletionAmbiguous[];
  /** Matched a stop the driver has not closed. Left as it is. */
  pendingCount: number;
  /** No OptimoRoute stop for this delivery: a push/sync gap, not a delivery outcome. Left untouched and listed by name. */
  unmatched: { deliveryPublicId: string; customerName: string }[];
  settled: { deliveryPublicId: string; customerName: string; reason: string }[];
};

export function completionAction(
  row: { status: "scheduled" | "paused" | "skipped" | "cancelled"; optimoCompletionStatus: string | null },
  optimoStatus: string | null,
  moved: boolean,
): "confirm" | "restore" | "skip" | "pending" | "leave" {
  if (moved || row.status === "paused" || row.status === "cancelled") return "leave";
  // A recorded success on a row that is still scheduled is final. A later pull that no
  // longer sees "success" must not skip it and put the tiffin back.
  if (row.status === "scheduled" && row.optimoCompletionStatus === "success") return "leave";
  if (optimoStatus === "success") return row.status === "skipped" ? "restore" : "confirm";
  if (optimoStatus === "failed") return row.status === "scheduled" ? "skip" : "leave";
  return "pending";
}

export function leaveReason(
  row: { status: "scheduled" | "paused" | "skipped" | "cancelled"; optimoCompletionStatus: string | null },
  moved: boolean,
): string {
  if (moved) return "Tiffins moved to another day";
  if (row.status === "paused") return "Paused — not revived from a route";
  if (row.status === "cancelled") return "Cancelled — not revived from a route";
  if (row.status === "scheduled" && row.optimoCompletionStatus === "success") return "Already confirmed delivered";
  if (row.status === "skipped" && row.optimoCompletionStatus === "failed") return "Already marked not delivered";
  return row.status === "skipped" ? "On hold" : "Left as it is";
}

/** A held/paused/cancelled day is never pushed, so having no stop is expected, not a gap. */
export function reportsUnmatched(status: "scheduled" | "paused" | "skipped" | "cancelled"): boolean {
  return status === "scheduled";
}

export type ApplyResult =
  | { kind: "outcome"; outcome: CompletionOutcome }
  | { kind: "pending" }
  | { kind: "leave"; reason: string };

export type PhoneMatch = { kind: "match"; stopKey: string } | { kind: "ambiguous"; candidateCount: number };

/**
 * Phone fallback for rows with no orderNo hit, strictly 1:1: stops already claimed by an exact
 * orderNo match are out, and a phone only matches when exactly one unclaimed stop and exactly one
 * of our orderNo-unmatched rows share it. Anything else is ambiguous, never a guess.
 */
export function phoneMatches(
  rows: { key: string; phone: string }[],
  stops: { key: string; orderNo: string; phone: string }[],
): Map<string, PhoneMatch> {
  const rowKeys = new Set(rows.map((r) => r.key));
  const free = stops.filter((s) => s.phone && !rowKeys.has(s.orderNo));
  const rowsByPhone = new Map<string, number>();
  for (const r of rows) {
    if (!r.phone || stops.some((s) => s.orderNo === r.key)) continue;
    rowsByPhone.set(r.phone, (rowsByPhone.get(r.phone) ?? 0) + 1);
  }
  const out = new Map<string, PhoneMatch>();
  for (const r of rows) {
    if (!r.phone || stops.some((s) => s.orderNo === r.key)) continue;
    const candidates = free.filter((s) => s.phone === r.phone);
    if (candidates.length === 1 && rowsByPhone.get(r.phone) === 1) out.set(r.key, { kind: "match", stopKey: candidates[0]!.key });
    else if (candidates.length > 0) out.set(r.key, { kind: "ambiguous", candidateCount: candidates.length });
  }
  return out;
}

export function tiffinsMoved<Id>(row: { delivery: { id: Id; mergedIntoDeliveryId: unknown; tiffinUnits: number } }, movedIds: Set<Id>): boolean {
  return row.delivery.mergedIntoDeliveryId != null || row.delivery.tiffinUnits === 0 || movedIds.has(row.delivery.id);
}
