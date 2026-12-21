import { sees as seesOrg, type Visible } from "@/lib/tenant/org-scope.d1";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { deliveries, orderActivities, orders } from "@/db/schema";
import { labelDeliveryStatus } from "@/lib/deliveries/label-status";
import { loadDayDeliveries, STATUS_DAY_STATUSES } from "@/lib/deliveries/day-deliveries";
import { effectiveAddress } from "@/lib/deliveries/row-state.d1";
import { loadExtraDates } from "@/lib/deliveries/delivery-extras";
import { missedPublicIdsOn } from "@/lib/deliveries/missed-where";
import { getCompletionDetails, searchOrdersForDate } from "./client";
import { movedSourceIds, tiffinsMoved } from "./completions";
import { listPaymentHeld, type PaymentHeldRow } from "./drivers";
import { normalisePhone } from "./push";
import { tripDetail } from "./trip-notes";
import type { OptimoSide, OurSide } from "./reconcile-reason";
import { assembleLedger, type DayLedger, type LedgerOptimoRow, type LedgerOurRow, type LedgerRow } from "./ledger.pure";

export { assembleLedger, type DayLedger, type LedgerOptimoRow, type LedgerOurRow, type LedgerRow };

/**
 * `visible` limits the board to the viewer's clients: their deliveries, and OptimoRoute stops that
 * name one of them. Stops naming no delivery of ours ("Not ours") show only to a viewer who sees every client.
 */
export async function buildDayLedger(date: string, today: string, visible: Visible): Promise<DayLedger> {
  const sees = (org: string | null) => org != null && seesOrg(visible, org);
  const dayRows = (await loadDayDeliveries(date, STATUS_DAY_STATUSES)).filter((r) => sees(r.order.organizationId));
  const ids = dayRows.map((r) => r.delivery.id);
  const dayIds = new Set(dayRows.map((r) => r.delivery.publicId));
  const mergedIds = dayRows.map((r) => r.delivery.mergedIntoDeliveryId).filter((v): v is bigint => v != null);

  const [movedIds, merged, pushed, paymentHeld, optimoOrders, extrasById, missedIds] = await Promise.all([
    movedSourceIds(ids),
    mergedIds.length
      ? db.select({ id: deliveries.id, date: deliveries.deliveryDate }).from(deliveries).where(inArray(deliveries.id, mergedIds))
      : Promise.resolve([]),
    ids.length
      ? db
          .selectDistinct({ deliveryId: orderActivities.deliveryId })
          .from(orderActivities)
          .where(and(inArray(orderActivities.deliveryId, ids), eq(orderActivities.type, "route_pushed")))
      : Promise.resolve([]),
    listPaymentHeld(date).then((rows) => (visible === "all" ? rows : rows.filter((h) => dayIds.has(h.deliveryPublicId)))),
    searchOrdersForDate(date),
    loadExtraDates(db, ids),
    date < today ? missedPublicIdsOn(date, today) : Promise.resolve(null),
  ]);

  const completions = await getCompletionDetails(optimoOrders.map((o) => o.id));
  const mergedDate = new Map(merged.map((m) => [m.id, m.date]));
  const pushedIds = new Set(pushed.map((p) => p.deliveryId));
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

  // Stops naming one of our deliveries that is not scheduled here (cancelled order, moved date, payment
  // in review) are still ours and removable; only orderNos absent from deliveries are "Not ours".
  const ourIds = new Set(ours.map((o) => o.deliveryPublicId));
  const unmatchedNos = [...new Set(optimo.map((o) => o.orderNo).filter((n): n is string => !!n && !ourIds.has(n)))];
  const knownStale = unmatchedNos.length
    ? (
        await db
          .select({ publicId: deliveries.publicId, fullName: orders.fullName, org: orders.organizationId })
          .from(deliveries)
          .innerJoin(orders, eq(orders.id, deliveries.orderId))
          .where(inArray(deliveries.publicId, unmatchedNos))
      )
        .filter((k) => sees(k.org))
        .map((k) => ({ orderNo: k.publicId, customerName: k.fullName }))
    : [];

  const staleNos = new Set(knownStale.map((k) => k.orderNo));
  const shownOptimo = visible === "all" ? optimo : optimo.filter((o) => o.orderNo != null && (ourIds.has(o.orderNo) || staleNos.has(o.orderNo)));
  return assembleLedger({ date, ours, paymentHeld, optimo: shownOptimo, knownStale });
}
