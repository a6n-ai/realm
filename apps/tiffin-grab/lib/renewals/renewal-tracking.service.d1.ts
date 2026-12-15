import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { LostReason } from "@/lib/inquiries/lost-reason";
import type { TrackActivityType, TrackStatus } from "@/lib/renewals/status";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope.d1";
import { loadPlanFacts, visibleTo, type PlanFact } from "./renewal-facts.d1";
import { trackRowsFromFacts, trackType, type TrackActivity, type TrackRow } from "./renewal-tracking.service.pure";

export { type TrackActivity, type TrackRow };

type InquiryActivityType = typeof s.inquiryActivities.$inferSelect.type;

// Other inquiry activity types (created, converted, ...) are not track activities.
const TRACK_TYPES: InquiryActivityType[] = ["note", "call", "whatsapp", "email", "callback", "reminder_sent"];
const isStatusChange = sql`(${s.inquiryActivities.type} = 'stage_change' and json_type(${s.inquiryActivities.details}, '$.renewalStatusTo') is not null)`;
const trackActivityWhere = or(inArray(s.inquiryActivities.type, TRACK_TYPES), isStatusChange);

const activityOrgScope = (visible: Visible) =>
  visible === "all" ? undefined : or(isNull(s.inquiryActivities.organizationId), orgScope(s.inquiryActivities.organizationId, visible));

export async function setTrackStatus(
  _db: Db,
  _orderPublicId: string,
  _input: { status: TrackStatus | null; lostReason?: LostReason; note?: string; nextFollowUpAt?: number | null },
): Promise<{ previous: TrackStatus | null }> {
  throw new Error("not ported: inquiry-links.service (ensureInquiryForOrder, mirrorRenewalActivity)");
}

export function addTrackNote(_db: Db, _orderPublicId: string, _note: string, _nextFollowUpAt?: number): Promise<void> {
  throw new Error("not ported: inquiry-links.service (ensureInquiryForOrder, mirrorRenewalActivity)");
}

export function logTrackActivity(
  _db: Db,
  _orderPublicId: string,
  _input: { type: "call" | "whatsapp" | "email" | "callback" | "reminder_sent"; note?: string; outcome?: string; nextFollowUpAt?: number; reminderKey?: string },
): Promise<void> {
  throw new Error("not ported: inquiry-links.service (ensureInquiryForOrder, logReminderSent, mirrorRenewalActivity)");
}

export async function listTrackActivities(db: Db, visible: Visible, orderPublicIds: string[]): Promise<Map<string, TrackActivity[]>> {
  const out = new Map<string, TrackActivity[]>();
  if (noVisibleOrgs(visible) || !orderPublicIds.length) return out;
  const idsJson = JSON.stringify(orderPublicIds);
  const rows = await db
    .select({
      orderPublicId: s.orders.id,
      publicId: s.inquiryActivities.id,
      type: s.inquiryActivities.type,
      note: s.inquiryActivities.note,
      outcome: s.inquiryActivities.outcome,
      details: s.inquiryActivities.details,
      nextFollowUpAt: s.inquiryActivities.nextFollowUpAt,
      createdAt: s.inquiryActivities.createdAt,
      createdBy: s.inquiryActivities.createdBy,
      actorName: s.users.name,
      actorEmail: s.users.email,
    })
    .from(s.inquiryActivities)
    .innerJoin(s.orders, eq(s.orders.id, s.inquiryActivities.orderId))
    .leftJoin(s.users, eq(s.users.id, s.inquiryActivities.createdBy))
    .where(
      and(
        sql`${s.orders.id} in (select value from json_each(${idsJson}))`,
        orgScope(s.orders.organizationId, visible),
        activityOrgScope(visible),
        trackActivityWhere,
      ),
    )
    .orderBy(desc(s.inquiryActivities.createdAt), desc(sql`${s.inquiryActivities}.rowid`));
  for (const { orderPublicId, publicId, type, note, outcome, details, nextFollowUpAt, createdAt, createdBy, actorName, actorEmail } of rows) {
    const d = (details ?? {}) as { renewalStatusFrom?: TrackStatus | null; renewalStatusTo?: TrackStatus | null };
    const list = out.get(orderPublicId) ?? [];
    list.push({
      publicId,
      type: trackType(type),
      note,
      outcome,
      fromStatus: type === "stage_change" ? (d.renewalStatusFrom ?? null) : null,
      toStatus: type === "stage_change" ? (d.renewalStatusTo ?? null) : null,
      nextFollowUpAt,
      createdAt,
      actor: { label: actorName ?? actorEmail ?? "System", kind: createdBy == null ? "system" : "staff" },
    });
    out.set(orderPublicId, list);
  }
  return out;
}

/** Newest activity per order, skipping bare status changes. */
export async function latestTrackActivities(
  db: Db,
  visible: Visible,
  orderPublicIds: string[],
): Promise<Map<string, { type: TrackActivityType; note: string | null; at: number }>> {
  const out = new Map<string, { type: TrackActivityType; note: string | null; at: number }>();
  if (noVisibleOrgs(visible) || !orderPublicIds.length) return out;
  const idsJson = JSON.stringify(orderPublicIds);
  const rows = await db.all<{ order_id: string; type: string; note: string | null; at: number }>(sql`
    SELECT order_id, type, note, at FROM (
      SELECT ${s.orders.id} AS order_id, ${s.inquiryActivities.type} AS type, ${s.inquiryActivities.note} AS note, ${s.inquiryActivities.createdAt} AS at,
        row_number() OVER (PARTITION BY ${s.orders.id} ORDER BY ${s.inquiryActivities.createdAt} DESC, ${s.inquiryActivities}.rowid DESC) AS rn
      FROM inquiry_activities
      INNER JOIN orders ON ${s.orders.id} = ${s.inquiryActivities.orderId}
      WHERE ${s.orders.id} IN (SELECT value FROM json_each(${idsJson}))
        AND ${orgScope(s.orders.organizationId, visible) ?? sql`1 = 1`}
        AND ${activityOrgScope(visible) ?? sql`1 = 1`}
        AND ${trackActivityWhere}
        AND NOT (${isStatusChange} AND (${s.inquiryActivities.note} IS NULL OR ${s.inquiryActivities.note} = ''))
    ) WHERE rn = 1`);
  for (const { order_id, type, note, at } of rows) {
    out.set(order_id, { type: trackType(type), note, at: Number(at) });
  }
  return out;
}

/** `facts`: already loaded plan facts covering these orders, to skip loading them again. */
export async function getTrackRows(
  db: Db,
  visible: Visible,
  orderPublicIds: string[],
  facts?: readonly PlanFact[],
): Promise<Map<string, TrackRow>> {
  if (noVisibleOrgs(visible) || !orderPublicIds.length) return new Map();
  const loaded = facts ?? (await loadPlanFacts(db, orderPublicIds));
  return trackRowsFromFacts(orderPublicIds, loaded.filter(visibleTo(visible)));
}
