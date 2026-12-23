import type { LostReason } from "@/lib/inquiries/lost-reason";
import type { RenewalStatus } from "@/lib/orders/queries.d1";
import { effectiveTrackStatus, type TrackStatus } from "@/lib/renewals/status";
import type { Visible } from "@/lib/tenant/org-scope";

export type RenewalOrderStatus = "pending" | "active" | "waitlisted" | "cancelled" | "paused" | "completed";

export type PlanFact<Id extends string | bigint = bigint> = {
  id: Id;
  orderPublicId: string;
  userId: Id | null;
  status: RenewalOrderStatus;
  startDate: string;
  trial: boolean;
  createdAt: number;
  organizationId: string | null;
  currentOwner: Id | null;
  fullName: string;
  deploymentId: string;
  phone: string | null;
  /** `plans.food_category`: a plan renews only within its own category. */
  foodCategory: string;
  /** The last non-cancelled delivery date, or null before any is scheduled. */
  last: string | null;
  /** Has a paid (or simulated paid) payment. */
  paid: boolean;
  /** Where the renewal stands: the best later plan by the same customer; trials count only later paid plans. */
  renewal: RenewalStatus;
  /** The same over every later plan, trials included (`renewalStatusSql()`): the customer page's "next". */
  renewalAny: RenewalStatus;
  /** The first booking among those later plans: when it renewed (`laterBookedAtFor`). */
  laterBookedAtFirst: number | null;
  /** The newest booking among those later plans (`laterBookedAtLatestFor`). */
  laterBookedAtLatest: number | null;
  /** The tracking inquiry's renewal fields (the lowest-id inquiry whose current order this is). */
  trackFollowUpAt: number | null;
  trackLostReason: LostReason | null;
  /** The tracking inquiry's own status, when and who set it (staff or auto), before overrides. */
  trackStaff: TrackStatus | null;
  trackStaffSetAt: number | null;
  trackStaffSource: "staff" | "auto" | null;
  /** Staff or auto status after a later booking overrides it (`effectiveTrackStatus`). */
  track: TrackStatus | null;
};

export type BasePlanFact<Id extends string | bigint = bigint> = Omit<
  PlanFact<Id>,
  "renewal" | "renewalAny" | "laterBookedAtFirst" | "laterBookedAtLatest" | "track"
>;

// "Later" plan statuses: cancelled never counts (laterOrderWhere).
const LATER: ReadonlySet<RenewalOrderStatus> = new Set(["pending", "waitlisted", "active", "paused", "completed"]);
const RUNNING_OR_DONE: ReadonlySet<RenewalOrderStatus> = new Set(["active", "paused", "completed"]);

/** Later plans: same customer, another plan, starts after this one and runs at least as long. A plan with no tiffins yet counts. */
function laterPlans<Id extends string | bigint>(o: BasePlanFact<Id>, byUser: Map<string, BasePlanFact<Id>[]>): BasePlanFact<Id>[] {
  if (o.userId == null) return [];
  const mine = o.last ?? "0001-01-01";
  return (byUser.get(String(o.userId)) ?? []).filter(
    (n) => n.id !== o.id && n.foodCategory === o.foodCategory && LATER.has(n.status) && n.startDate > o.startDate && (n.last ?? "9999-12-31") >= mine,
  );
}

/** Running, finished or paid wins over unpaid, which wins over waitlisted. Trials only count later paid (non-trial) plans. */
export function renewalOf(later: readonly Pick<BasePlanFact<string | bigint>, "status" | "paid">[]): RenewalStatus {
  if (later.some((n) => RUNNING_OR_DONE.has(n.status) || n.paid)) return "renewed";
  if (later.some((n) => n.status === "pending")) return "unpaid";
  if (later.some((n) => n.status === "waitlisted")) return "waitlisted";
  return "none";
}

export function computePlanFacts<Id extends string | bigint>(base: readonly BasePlanFact<Id>[]): PlanFact<Id>[] {
  const byUser = new Map<string, BasePlanFact<Id>[]>();
  for (const o of base) if (o.userId != null) (byUser.get(String(o.userId)) ?? byUser.set(String(o.userId), []).get(String(o.userId))!).push(o);

  return base.map((o) => {
    const any = laterPlans(o, byUser);
    const later = o.trial ? any.filter((n) => !n.trial) : any;
    const renewal = renewalOf(later);
    const renewalAny = renewalOf(any);
    const laterBookedAtFirst = later.length ? Math.min(...later.map((n) => n.createdAt)) : null;
    const laterBookedAtLatest = later.length ? Math.max(...later.map((n) => n.createdAt)) : null;
    const track = effectiveTrackStatus({
      staff: o.trackStaff,
      staffSetAt: o.trackStaffSetAt,
      staffSource: o.trackStaffSource,
      computed: renewal,
      laterBookedAt: laterBookedAtLatest,
    }).status;
    return { ...o, renewal, renewalAny, laterBookedAtFirst, laterBookedAtLatest, track };
  });
}

export const visibleTo =
  <T extends { organizationId: string | null }>(visible: Visible) =>
  (p: T): boolean =>
    visible === "all" || (p.organizationId != null && visible.includes(p.organizationId));
