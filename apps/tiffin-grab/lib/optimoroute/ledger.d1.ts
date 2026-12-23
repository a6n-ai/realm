import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { loadDayDeliveries, STATUS_DAY_STATUSES } from "@/lib/deliveries/day-deliveries.d1";
import { loadExtraDates } from "@/lib/deliveries/delivery-extras.d1";
import { labelDeliveryStatus } from "@/lib/deliveries/label-status";
import { missedPublicIdsOn } from "@/lib/deliveries/missed-where.d1";
import { effectiveAddress } from "@/lib/deliveries/row-state.d1";
import { chunks } from "@/lib/menu/batch.d1";
import { sees as seesOrg, type Visible } from "@/lib/tenant/org-scope.d1";
import { getCompletionDetails, searchOrdersForDate } from "./client";
import { movedSourceIds } from "./completions.d1";
import { tiffinsMoved } from "./completions.pure";
import { listPaymentHeld } from "./drivers.d1";
import { assembleLedger, type DayLedger, type LedgerOptimoRow, type LedgerOurRow } from "./ledger.pure";
import { normalisePhone } from "./push.pure";
import { tripDetail } from "./trip-notes.pure";

export { assembleLedger } from "./ledger.pure";

/**
 * `visible` limits the board to the viewer's clients: their deliveries, and OptimoRoute stops that name one of them. Stops naming no
 * delivery of ours ("Not ours") show only to a viewer who sees every client.
 */
export async function buildDayLedger(db: Db, date: string, today: string, visible: Visible): Promise<DayLedger> {
  const sees = (org: string | null) => org != null && seesOrg(visible, org);
  const dayRows = (await loadDayDeliveries(db, date, "all", STATUS_DAY_STATUSES, "route")).filter((r) => sees(r.order.organizationId));
  const ids = dayRows.map((r) => r.delivery.id);
  const dayIds = new Set(dayRows.map((r) => r.delivery.publicId));
  const mergedIds = dayRows.map((r) => r.delivery.mergedIntoDeliveryId).filter((v): v is string => v != null);

  const [movedIds, merged, pushed, paymentHeld, optimoOrders, extrasById, missedIds] = await Promise.all([
    movedSourceIds(db, ids),
    selectMergedDates(db, mergedIds),
    selectPushed(db, ids),
    listPaymentHeld(db, date).then((rows) => (visible === "all" ? rows : rows.filter((h) => dayIds.has(h.deliveryPublicId)))),
    searchOrdersForDate(date),
    loadExtraDates(db, ids),
    date < today ? missedPublicIdsOn(db, date, today) : Promise.resolve(null),
  ]);

  const completions = await getCompletionDetails(optimoOrders.map((o) => o.id));
  const mergedDate = new Map(merged.map((m) => [m.id, m.date]));
  const pushedIds = new Set(pushed);
  const now = Date.now();

  const ours: LedgerOurRow[] = dayRows.map((r) => ({
    deliveryPublicId: r.delivery.publicId,
    customerName: effectiveAddress(r.delivery, r.order).fullName,
    phone: r.customerPhone ?? null,
    orderId: r.order.deploymentId,
    tiffinUnits: r.delivery.tiffinUnits,
    ourStatus: labelDeliveryStatus(r.delivery, now),
    side: {
      status: r.delivery.status,
      optimoCompletionStatus: r.delivery.optimoCompletionStatus,
      optimoCompletionNote: r.delivery.optimoCompletionNote,
      mergedIntoDate: r.delivery.mergedIntoDeliveryId != null ? (mergedDate.get(r.delivery.mergedIntoDeliveryId) ?? null) : null,
      moved: tiffinsMoved(r, movedIds) && r.delivery.mergedIntoDeliveryId == null,
      everPushed: pushedIds.has(r.delivery.id),
      missed: missedIds ? missedIds.has(r.delivery.publicId) : null,
    },
    coverage: tripDetail(r, extrasById.get(r.delivery.id)).coverage,
  }));

  const optimo: LedgerOptimoRow[] = optimoOrders.map((o) => {
    const info = o.scheduleInformation ?? null;
    const done = completions.get(o.id)?.status;
    return {
      id: o.id,
      orderNo: o.data?.orderNo?.trim() || null,
      phone: normalisePhone(o.data?.customField1 ?? o.data?.phone),
      driver: info ? (info.driverName?.trim() || info.driverSerial?.trim() || null) : null,
      stopNumber: info?.stopNumber ?? null,
      status: done === "success" || done === "failed" || done === "rejected" ? done : info ? "scheduled" : "unscheduled",
    };
  });

  // Stops naming one of our deliveries that is not scheduled here (cancelled order, moved date, payment in review) are still ours and
  // removable; only orderNos absent from deliveries are "Not ours".
  const ourIds = new Set(ours.map((o) => o.deliveryPublicId));
  const unmatchedNos = [...new Set(optimo.map((o) => o.orderNo).filter((n): n is string => !!n && !ourIds.has(n)))];
  const knownStale: { orderNo: string; customerName: string }[] = [];
  for (const part of chunks(unmatchedNos)) {
    const rows = await db
      .select({ publicId: s.deliveries.publicId, fullName: s.orders.fullName, org: s.orders.organizationId })
      .from(s.deliveries)
      .innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId))
      .where(inArray(s.deliveries.publicId, part));
    for (const k of rows) if (sees(k.org)) knownStale.push({ orderNo: k.publicId, customerName: k.fullName });
  }

  const staleNos = new Set(knownStale.map((k) => k.orderNo));
  const shownOptimo = visible === "all" ? optimo : optimo.filter((o) => o.orderNo != null && (ourIds.has(o.orderNo) || staleNos.has(o.orderNo)));
  return assembleLedger({ date, ours, paymentHeld, optimo: shownOptimo, knownStale });
}

async function selectMergedDates(db: Db, ids: string[]): Promise<{ id: string; date: string }[]> {
  const out: { id: string; date: string }[] = [];
  for (const part of chunks(ids)) {
    out.push(...(await db.select({ id: s.deliveries.id, date: s.deliveries.deliveryDate }).from(s.deliveries).where(inArray(s.deliveries.id, part))));
  }
  return out;
}

/** Deliveries that ever had a route_pushed activity. */
async function selectPushed(db: Db, ids: string[]): Promise<string[]> {
  const out: string[] = [];
  for (const part of chunks(ids, 80)) {
    const rows = await db
      .selectDistinct({ deliveryId: s.orderActivities.deliveryId })
      .from(s.orderActivities)
      .where(and(inArray(s.orderActivities.deliveryId, part), eq(s.orderActivities.type, "route_pushed")));
    for (const r of rows) if (r.deliveryId != null) out.push(r.deliveryId);
  }
  return out;
}
