// D1 sibling of missed-deliveries.service.ts. Reads are computed on read, no stored status (see the PG file for what "missed" means).
import { ValidationError } from "@foundry/commons";
import { makePublicId } from "@foundry/database";
import { and, asc, desc, eq, gt, inArray, isNull, lt, ne, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { APP_DEFAULTS } from "@/db/schema/app-defaults";
import { appTodayIso } from "@/lib/dates/today";
import { RUNNING_OR_DONE } from "@/lib/orders/status";
import { orgScope, noVisibleOrgs, sees, type Visible } from "@/lib/tenant/org-scope.d1";
import { withOrderLock } from "@/lib/orders/order-lock.d1";
import { rescheduleDelivery } from "./calendar/reschedule";
import type { CalendarDeps, SyncedStop } from "./calendar/deps";

export type MissedKind = "not_sent" | "no_confirmation";

export type MissedDeliveryRow = {
  deliveryPublicId: string;
  deliveryDate: string;
  tiffinUnits: number;
  kind: MissedKind;
  driver: string | null;
  orderPublicId: string;
  orderCode: string;
  customerName: string;
  planName: string;
};

export type MissedReconcileResult = { days: number; delivered: number; notDelivered: number; stillMissed: number };

/** What the reconcile needs from OptimoRoute: injected, never imported (it is a network call and PG-bound). */
export type MissedReconcileEnv = {
  isInstalled(): Promise<boolean>;
  pullCompletions(date: string, actorId: string | null): Promise<{ outcomes: { deliveryPublicId: string; action: string }[] }>;
};

const newActivityId = makePublicId("oac");

async function todayIso(db: Db, now: number): Promise<string> {
  const [row] = await db.select({ timezone: s.app.timezone }).from(s.app).limit(1);
  return appTodayIso(row?.timezone ?? APP_DEFAULTS.timezone, now);
}

/** Needs `deliveries` joined to `orders`. */
function missedWhere(today: string, visible: Visible): SQL {
  return and(
    eq(s.deliveries.status, "scheduled"),
    lt(s.deliveries.deliveryDate, today),
    or(isNull(s.deliveries.optimoCompletionStatus), ne(s.deliveries.optimoCompletionStatus, "success")),
    gt(s.deliveries.tiffinUnits, 0),
    isNull(s.deliveries.mergedIntoDeliveryId),
    // A cancelled plan's days are void; only these statuses can still owe past days.
    inArray(s.orders.status, [...RUNNING_OR_DONE]),
    sql`not exists (select 1 from deliveries c where c.complimentary_for_delivery_id = ${s.deliveries.id})`,
    orgScope(s.orders.organizationId, visible),
  )!;
}

export async function countMissedDeliveries(db: Db, visible: Visible, now = Date.now()): Promise<number> {
  if (noVisibleOrgs(visible)) return 0;
  const [row] = await db.select({ count: sql<number>`count(*)` }).from(s.deliveries)
    .innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId))
    .where(missedWhere(await todayIso(db, now), visible));
  return Number(row?.count ?? 0);
}

export async function listMissedDeliveries(db: Db, visible: Visible, now = Date.now()): Promise<MissedDeliveryRow[]> {
  if (noVisibleOrgs(visible)) return [];
  const rows = await db.select({
    deliveryPublicId: s.deliveries.publicId,
    deliveryDate: s.deliveries.deliveryDate,
    tiffinUnits: s.deliveries.tiffinUnits,
    routeSyncedAt: s.deliveries.routeSyncedAt,
    driver: sql<string | null>`coalesce(${s.deliveries.routeDriverName}, ${s.deliveries.routeDriverSerial})`,
    orderPublicId: s.orders.publicId,
    orderCode: s.orders.deploymentId,
    customerName: s.orders.fullName,
    planName: s.plans.name,
  }).from(s.deliveries)
    .innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId))
    .innerJoin(s.plans, eq(s.plans.id, s.orders.planId))
    .where(missedWhere(await todayIso(db, now), visible))
    .orderBy(desc(s.deliveries.deliveryDate), asc(s.orders.deploymentId));
  return rows.map(({ routeSyncedAt, ...r }) => ({ ...r, kind: routeSyncedAt == null ? "not_sent" : "no_confirmation" }));
}

/**
 * Asks OptimoRoute about every day on the list, with the same pull Dispatch runs per day: a `success` stop confirms the delivery, a `failed`
 * stop puts it on hold with its tiffin in the pool. Days are pulled one at a time; each pull reads the whole day's routes.
 */
export async function reconcileMissedDeliveries(db: Db, visible: Visible, actorId: string | null, env: MissedReconcileEnv, now = Date.now()): Promise<MissedReconcileResult> {
  if (!(await env.isInstalled())) return { days: 0, delivered: 0, notDelivered: 0, stillMissed: await countMissedDeliveries(db, visible, now) };
  const missed = await listMissedDeliveries(db, visible, now);
  const ids = new Set(missed.map((r) => r.deliveryPublicId));
  const dates = [...new Set(missed.map((r) => r.deliveryDate))].sort();
  let delivered = 0;
  let notDelivered = 0;
  for (const date of dates) {
    const { outcomes } = await env.pullCompletions(date, actorId);
    for (const o of outcomes) {
      if (!ids.has(o.deliveryPublicId)) continue;
      if (o.action === "confirmed") delivered += 1;
      else if (o.action === "skipped") notDelivered += 1;
    }
  }
  return { days: dates.length, delivered, notDelivered, stillMissed: await countMissedDeliveries(db, visible, now) };
}

type D1Like = { prepare(q: string): { bind(...v: unknown[]): unknown }; batch(s: unknown[]): Promise<{ meta: { changes: number } }[]> };

/**
 * A missed day that did not go out: put it on hold, then move its tiffin to `date` with the same Move the order page uses. The hold is written
 * here rather than through the admin "Not delivered" action, which also deletes the stop from OptimoRoute and would erase the day's route history.
 * If the move is refused (no such plan day, cutoff passed...) the day goes back to missed as it was.
 *
 * `visible` is required: a delivery of an organization the actor cannot see answers like a day that is no longer missed (fails closed).
 */
export async function moveMissedDelivery(
  db: Db,
  deliveryId: string,
  date: string,
  actorId: string | null,
  visible: Visible,
  deps: CalendarDeps,
  now = Date.now(),
): Promise<{ carriedOn: string; oldStop: SyncedStop | null; refreshIds: string[] }> {
  const gone = () => new ValidationError("This day is no longer missed. Refresh the list.");
  const [pre] = await db.select({ orderId: s.deliveries.orderId, organizationId: s.orders.organizationId }).from(s.deliveries)
    .innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId)).where(eq(s.deliveries.id, deliveryId)).limit(1);
  if (!pre) throw gone();
  if (visible !== "all" && (pre.organizationId == null || !sees(visible, pre.organizationId))) throw gone();
  const today = await todayIso(db, now);
  const d1 = (db as unknown as { $client: D1Like }).$client;
  const activityId = newActivityId();

  await withOrderLock(pre.orderId, async (still) => {
    const [row] = await db.select({ id: s.deliveries.id, orderId: s.deliveries.orderId, deliveryDate: s.deliveries.deliveryDate }).from(s.deliveries).where(eq(s.deliveries.id, deliveryId)).limit(1);
    if (!row) throw gone();
    if (!(await still())) throw gone();
    // The guard is in the write: another writer that held or confirmed the day first leaves it matching nothing, and the activity is gated on that flip.
    const [flip] = await d1.batch([
      d1.prepare(`UPDATE deliveries SET status = 'skipped', updated_at = ?2 WHERE id = ?1 AND status = 'scheduled' AND delivery_date < ?3 AND (optimo_completion_status IS NULL OR optimo_completion_status <> 'success')`).bind(deliveryId, now, today),
      d1.prepare(`INSERT INTO order_activities (id, created_at, order_id, delivery_id, type, note, created_by, organization_id) SELECT ?1, ?2, order_id, id, 'skipped', ?3, ?4, organization_id FROM deliveries WHERE id = ?5 AND changes() > 0`)
        .bind(activityId, now, `Missed ${row.deliveryDate}: not delivered, moving to ${date}`, actorId, deliveryId),
    ]);
    if (flip!.meta.changes === 0) throw gone();
  });

  try {
    const r = await rescheduleDelivery(db, deliveryId, date, actorId, deps, { now });
    return { carriedOn: r.carriedOn, oldStop: r.oldStop, refreshIds: r.refreshIds };
  } catch (e) {
    await withOrderLock(pre.orderId, async () => {
      await d1.batch([
        d1.prepare(`UPDATE deliveries SET status = 'scheduled', updated_at = ?2 WHERE id = ?1 AND status = 'skipped'`).bind(deliveryId, now),
        d1.prepare(`DELETE FROM order_activities WHERE id = ?1`).bind(activityId),
      ]);
    });
    throw e;
  }
}
