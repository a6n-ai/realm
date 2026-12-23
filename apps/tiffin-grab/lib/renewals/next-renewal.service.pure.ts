import type { Visible } from "@/lib/tenant/org-scope";
import { addDaysIso } from "@foundry/commons/util/dates";
import { OPEN_TRACKS } from "@/lib/renewals/filters";
import type { PlanFact } from "./renewal-facts.pure";

export type RenewalReason = "overdue" | "due" | "renew";
/** `owner`: the plan's current owner publicId, UNASSIGNED_OWNER, or null for every owner. */
export type RenewalQueueScope = { visible: Visible; owner: string | null };
export type QueueDayBounds = { dayStart: number; dayEnd: number };

const NO_REASON = 4;
export const REASON_BY_RANK: Record<number, RenewalReason> = { 0: "overdue", 1: "due", 2: "renew", 3: "renew" };
const RUNNING_OR_DONE = new Set(["active", "paused", "completed"]);
const OPEN = new Set<string | null>(OPEN_TRACKS.map((t) => (t === "new" ? null : t)));

export const isEmptyScope = (scope: RenewalQueueScope) => scope.visible !== "all" && scope.visible.length === 0;

/**
 * The one ranking: overdue follow-ups, then due today, then plans in the renew window (ending within 7 days,
 * then lapsed within 14, nothing booked after). Lower rank first, then the signal (oldest follow-up, or
 * soonest last tiffin), then order id. Plans with an upcoming follow-up are never in the queue.
 */
export function rankPlans<Id extends string | bigint = bigint>(
  facts: readonly PlanFact<Id>[],
  today: string,
  day: QueueDayBounds,
): { fact: PlanFact<Id>; rank: number }[] {
  const endingBy = addDaysIso(today, 7), lapsedFrom = addDaysIso(today, -14), yesterday = addDaysIso(today, -1);
  const ranked: { fact: PlanFact<Id>; rank: number; signal: number }[] = [];
  for (const p of facts) {
    if (!RUNNING_OR_DONE.has(p.status) || !OPEN.has(p.track)) continue;
    // The Open tracks exclude renewed / not renewed, so every plan here can show a follow-up.
    const at = p.trackFollowUpAt;
    if (at != null && at >= day.dayEnd) continue;
    const overdue = at != null && at < day.dayStart;
    const due = at != null && at >= day.dayStart && at < day.dayEnd;
    const last = p.last;
    const running = p.status === "active" || p.status === "paused";
    const window = p.renewal === "none" && last != null && ((running && last >= today && last <= endingBy) || (last >= lapsedFrom && last <= yesterday));
    const rank = overdue ? 0 : due ? 1 : window && last >= today ? 2 : window ? 3 : NO_REASON;
    if (rank === NO_REASON) continue;
    const signal = rank <= 1 ? at! : Date.parse(`${last}T00:00:00Z`);
    ranked.push({ fact: p, rank, signal });
  }
  ranked.sort((a, b) => a.rank - b.rank || a.signal - b.signal || (a.fact.id < b.fact.id ? -1 : a.fact.id > b.fact.id ? 1 : 0));
  return ranked;
}
