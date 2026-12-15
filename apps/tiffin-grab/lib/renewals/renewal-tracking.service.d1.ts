import { NotFoundError, ValidationError } from "@foundry/commons";
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { ensureInquiryForOrder, logReminderSent, mirrorRenewalActivity, type LinkEnv } from "@/lib/inquiries/inquiry-links.d1";
import { assertFiniteFollowUp, type LostReason } from "@/lib/inquiries/lost-reason";
import { isClosedTrack, type TrackActivityType, type TrackStatus } from "@/lib/renewals/status";
import { noVisibleOrgs, orgScope, type Visible } from "@/lib/tenant/org-scope.d1";
import { loadPlanFacts, visibleTo, type PlanFact } from "./renewal-facts.d1";
import { trackRowsFromFacts, trackType, type TrackActivity, type TrackRow } from "./renewal-tracking.service.pure";

export { type TrackActivity, type TrackRow };
export type TrackActor = { userId: string; visible: Visible };

type InquiryActivityType = typeof s.inquiryActivities.$inferSelect.type;

// Other inquiry activity types (created, converted, ...) are not track activities.
const TRACK_TYPES: InquiryActivityType[] = ["note", "call", "whatsapp", "email", "callback", "reminder_sent"];
const isStatusChange = sql`(${s.inquiryActivities.type} = 'stage_change' and json_type(${s.inquiryActivities.details}, '$.renewalStatusTo') is not null)`;
const trackActivityWhere = or(inArray(s.inquiryActivities.type, TRACK_TYPES), isStatusChange);

const activityOrgScope = (visible: Visible) =>
  visible === "all" ? undefined : or(isNull(s.inquiryActivities.organizationId), orgScope(s.inquiryActivities.organizationId, visible));

async function orderFor(db: Db, visible: Visible, orderPublicId: string) {
  if (noVisibleOrgs(visible)) throw new NotFoundError("Order not found");
  const [o] = await db
    .select({ id: s.orders.id })
    .from(s.orders)
    .where(and(eq(s.orders.id, orderPublicId), orgScope(s.orders.organizationId, visible)))
    .limit(1);
  if (!o) throw new NotFoundError("Order not found");
  return o;
}

async function statusOf(db: Db, visible: Visible, orderPublicId: string): Promise<TrackStatus | null> {
  return (await getTrackRows(db, visible, [orderPublicId])).get(orderPublicId)?.status ?? null;
}

const linkEnvOf = (env: Partial<LinkEnv>): LinkEnv => ({
  now: env.now ?? Date.now(),
  systemUserId: env.systemUserId ?? (async () => null),
  roll: env.roll,
});

export async function setTrackStatus(
  db: Db,
  actor: TrackActor,
  orderPublicId: string,
  input: { status: TrackStatus | null; lostReason?: LostReason; note?: string; nextFollowUpAt?: number | null },
  env: Partial<LinkEnv> = {},
): Promise<{ previous: TrackStatus | null }> {
  if (input.status === "not_renewed" && !input.lostReason) {
    throw new ValidationError("A reason is required to mark a plan not renewed");
  }
  assertFiniteFollowUp(input.nextFollowUpAt);
  const order = await orderFor(db, actor.visible, orderPublicId);
  const linkEnv = linkEnvOf(env);
  // A plan with no inquiry gets its round opened first, so the status has a row to live on.
  await ensureInquiryForOrder(db, order.id, linkEnv);
  const previous = await statusOf(db, actor.visible, orderPublicId);
  const closed = isClosedTrack(input.status);
  const nextFollowUpAt = closed ? null : input.nextFollowUpAt;
  const lostReason = input.status === "not_renewed" ? (input.lostReason ?? null) : null;
  await mirrorRenewalActivity(
    db,
    order.id,
    {
      type: "status_change",
      note: input.note?.trim() || null,
      nextFollowUpAt,
      status: { from: previous, to: input.status, lostReason },
    },
    { now: linkEnv.now, actorId: actor.userId },
  );
  return { previous };
}

async function recordActivity(
  db: Db,
  actor: TrackActor,
  orderPublicId: string,
  input: { type: TrackActivityType; note?: string; outcome?: string; nextFollowUpAt?: number; reminderKey?: string },
  env: Partial<LinkEnv> = {},
) {
  assertFiniteFollowUp(input.nextFollowUpAt);
  const order = await orderFor(db, actor.visible, orderPublicId);
  if (input.nextFollowUpAt != null && isClosedTrack(await statusOf(db, actor.visible, orderPublicId))) {
    throw new ValidationError("A closed plan cannot have a follow-up");
  }
  const linkEnv = linkEnvOf(env);
  await ensureInquiryForOrder(db, order.id, linkEnv);
  if (input.type === "reminder_sent") {
    await logReminderSent(db, order.id, input.reminderKey, { now: linkEnv.now, actorId: actor.userId });
    return;
  }
  await mirrorRenewalActivity(
    db,
    order.id,
    {
      type: input.type,
      note: input.note ?? null,
      outcome: input.outcome ?? null,
      ...(input.nextFollowUpAt != null ? { nextFollowUpAt: input.nextFollowUpAt } : {}),
    },
    { now: linkEnv.now, actorId: actor.userId },
  );
}

export function addTrackNote(
  db: Db,
  actor: TrackActor,
  orderPublicId: string,
  note: string,
  nextFollowUpAt?: number,
  env: Partial<LinkEnv> = {},
): Promise<void> {
  return recordActivity(db, actor, orderPublicId, { type: "note", note, nextFollowUpAt }, env);
}

export function logTrackActivity(
  db: Db,
  actor: TrackActor,
  orderPublicId: string,
  input: { type: "call" | "whatsapp" | "email" | "callback" | "reminder_sent"; note?: string; outcome?: string; nextFollowUpAt?: number; reminderKey?: string },
  env: Partial<LinkEnv> = {},
): Promise<void> {
  return recordActivity(db, actor, orderPublicId, input, env);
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
