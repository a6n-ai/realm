import type { PlanType, RenewalRange, RenewalsFilter } from "@/lib/renewals/filters";
import type { TrackActivity, TrackRow } from "./renewal-tracking.service.pure";
import type { PlanFact } from "./renewal-facts.pure";
import { renewalMatches, renewalOrder } from "./renewal-filter";

export type DayBounds = { dayStart: number; dayEnd: number };
export type TrackQueueCounts = { renew: number; due: number; overdue: number; upcoming: number; open: number; closed: number };

export const NO_TRACK: TrackRow = { status: null, source: null, lostReason: null, nextFollowUpAt: null, laterBookedAt: null };

/** An auto status has no row to read, so its timeline entry is made here: the booking that set it. */
export function withBookingEntry(orderPublicId: string, track: TrackRow, acts: TrackActivity[]): TrackActivity[] {
  if (track.source !== "auto" || track.laterBookedAt == null) return acts;
  const entry: TrackActivity = {
    publicId: `auto-${orderPublicId}`,
    type: "status_change",
    note: "New plan booked",
    outcome: null,
    fromStatus: null,
    toStatus: track.status,
    nextFollowUpAt: null,
    createdAt: track.laterBookedAt,
    actor: { label: "System", kind: "system" },
  };
  return [...acts, entry].sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * What AWS SES told us about one reminder. SES reports delivery, bounces and spam complaints; it never
 * says whether mail landed in a spam folder, and opens are not tracked on transactional mail (spam risk).
 */
export type ReminderDelivery = "queued" | "sent" | "delivered" | "bounced" | "spam" | "failed";

/** `daysLeft` is 5 or 1 for the automatic reminder; null when staff sent it by hand. */
export type RenewalReminder = {
  sentAt: number;
  daysLeft: number | null;
  byStaff: boolean;
  orderPublicId: string | null;
  delivery: ReminderDelivery;
  deliveredAt: number | null;
  error: string | null;
};

/** The customer's address is blocked after a hard bounce or spam complaint: no email reaches them. */
/** since is null for a Relay suppression, which carries no date here. */
export type EmailBlock = { reason: "bounce" | "complaint" | "other"; since: number | null };

/**
 * One reminder's outcome. A block that started after the send is what that send ran into: a complaint
 * after delivery means the customer marked it spam; a bounce on an undelivered send means it bounced.
 */
export function reminderDelivery(status: string, deliveredAt: number | null, sentAt: number, block: EmailBlock | null): ReminderDelivery {
  if (status === "failed") return "failed";
  if (status === "pending" || status === "processing") return "queued";
  const after = block != null && block.since != null && block.since >= sentAt;
  if (deliveredAt != null) return after && block.reason === "complaint" ? "spam" : "delivered";
  return after && block.reason === "bounce" ? "bounced" : "sent";
}

export function matchAndSortPlans<Id extends string | bigint>(
  facts: readonly PlanFact<Id>[],
  f: RenewalsFilter,
  today: string,
  range: RenewalRange,
  day: DayBounds,
  ownerId: Id | null,
): PlanFact<Id>[] {
  const keep = renewalMatches(f, { today, range, day, ownerId: ownerId as never }) as unknown as (p: PlanFact<Id>) => boolean;
  const cmp = renewalOrder(today) as unknown as (a: PlanFact<Id>, b: PlanFact<Id>) => number;
  return facts.filter(keep).sort(cmp);
}

export function summarizeRenewalCounts<Id extends string | bigint>(
  facts: readonly PlanFact<Id>[],
  type: PlanType | null,
  today: string,
  range: RenewalRange,
): { plans: number; renewed: number; renewedNotPaid: number; notRenewed: number; lapsed: number } {
  const c = { plans: 0, renewed: 0, renewedNotPaid: 0, notRenewed: 0, lapsed: 0 };
  const f: RenewalsFilter = {
    tab: "renewals",
    type,
    track: null,
    followUp: null,
    dateBy: range.by,
    ending: null,
    ended: null,
    status: null,
    renewed: null,
    from: null,
    to: null,
    q: "",
  };
  const keep = renewalMatches(f, { today, range, day: { dayStart: 0, dayEnd: 0 }, ownerId: null }) as unknown as (p: PlanFact<Id>) => boolean;
  for (const p of facts) {
    if (!keep(p)) continue;
    c.plans++;
    if (p.renewal === "renewed") c.renewed++;
    else if (p.renewal === "unpaid" || p.renewal === "waitlisted") c.renewedNotPaid++;
    // A plan with no tiffins yet is neither.
    else if (p.last != null) p.last >= today ? c.notRenewed++ : c.lapsed++;
  }
  return c;
}

export function parseRenewalReminders(
  reminderRows: readonly { sentAt: number | string; status: string; key: string | null; deliveredAt: number | null; error: string | null }[],
  visiblePlans: ReadonlySet<string>,
  emailBlock: EmailBlock | null,
): RenewalReminder[] {
  return reminderRows
    .map((r) => {
      const [, orderPublicId, , days] = (r.key ?? "").split(":");
      const byStaff = days?.startsWith("staff") ?? false;
      const sentAt = Number(r.sentAt);
      return {
        sentAt,
        daysLeft: !byStaff && days ? Number(days) : null,
        byStaff,
        orderPublicId: orderPublicId ?? null,
        delivery: reminderDelivery(r.status, r.deliveredAt, sentAt, emailBlock),
        deliveredAt: r.deliveredAt == null ? null : Number(r.deliveredAt),
        error: r.error ?? null,
      };
    })
    .filter((r) => r.orderPublicId != null && visiblePlans.has(r.orderPublicId));
}

export function computePrevTotals(
  history: readonly { id: string | bigint; userId: string | bigint | null; total: string }[],
): Map<string, string | null> {
  // Walk each customer's plans in created order; lag(total) is the previous plan.
  let lastUser: string | null = null;
  let lastTotal: string | null = null;
  const prevById = new Map<string, string | null>();
  for (const h of history) {
    const uid = String(h.userId);
    if (uid !== lastUser) {
      lastUser = uid;
      lastTotal = null;
    }
    prevById.set(String(h.id), lastTotal);
    lastTotal = h.total;
  }
  return prevById;
}
