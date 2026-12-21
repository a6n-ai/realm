import { and, eq, isNotNull, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { foodCategoryRef } from "@/lib/catalog/food-category-ref.d1";
import type { CalendarDeps } from "@/lib/deliveries/calendar/deps";
import { loadDayDeliveries } from "@/lib/deliveries/day-deliveries.d1";
import { effectiveAddress } from "@/lib/deliveries/row-state.d1";
import { PENDING } from "@/lib/payments/status";
import type { Visible } from "@/lib/tenant/org-scope.d1";
import { paymentStatusIn, planPaymentSql } from "@/lib/payments/status-sql.d1";
import type { DispatchRow, KnownDriver, PaymentHeldRow } from "./drivers.pure";
import { stopNotes } from "./trip-notes.pure";
import { loadTripDetailsD1 } from "./trip-notes.d1";

// OptimoRoute exposes no driver-roster endpoint: a driver's serial/name pair only exists on a route it has already planned (the pull
// stores it on deliveries), so it is read back rather than kept in a stale-cache table.
export async function listKnownDrivers(db: Db): Promise<KnownDriver[]> {
  // Newest-synced first, one row per serial, so a renamed driver wins over the stale name instead of both surviving as picklist keys.
  const rows = await db
    .select({ driverSerial: s.deliveries.routeDriverSerial, driverName: s.deliveries.routeDriverName })
    .from(s.deliveries)
    .where(isNotNull(s.deliveries.routeDriverSerial))
    .orderBy(sql`${s.deliveries.routeSyncedAt} DESC NULLS LAST`);

  const bySerial = new Map<string, KnownDriver>();
  for (const r of rows) {
    if (r.driverSerial == null) continue;
    if (!bySerial.has(r.driverSerial)) bySerial.set(r.driverSerial, { driverSerial: r.driverSerial, driverName: r.driverName });
  }
  return [...bySerial.values()].sort((a, b) => a.driverSerial.localeCompare(b.driverSerial));
}

/** Same scheduled-deliveries read the push uses, plus the driver fields the push preview doesn't need. */
/** `visible` limits the rows to the viewer's clients. */
export async function buildDispatchRows(db: Db, deps: CalendarDeps, date: string, visible: Visible = "all"): Promise<DispatchRow[]> {
  const rows = await loadDayDeliveries(db, date, visible, undefined, "route");
  const trips = await loadTripDetailsD1(db, deps, rows);
  const nameOf = new Map((await foodCategoryRef(db)).map((c) => [c.key, c.name]));
  return rows.map((row) => {
    const trip = trips.get(row.delivery.id)!;
    const address = effectiveAddress(row.delivery, row.order);
    return {
      orderNo: row.delivery.publicId,
      category: nameOf.get(row.foodCategory) ?? row.foodCategory,
      customerName: address.fullName,
      phone: row.customerPhone ?? null,
      tiffinUnits: trip.units,
      coveredDates: trip.covered,
      coverage: trip.coverage,
      notes: stopNotes(address.addressUnit, row.driverNote, trip),
      routeDriverSerial: row.delivery.routeDriverSerial,
      routeDriverName: row.delivery.routeDriverName,
      routeStopNumber: row.delivery.routeStopNumber,
      routeSyncedAt: row.delivery.routeSyncedAt,
    };
  });
}

/** Scheduled but kept off labels and OptimoRoute until the payment is confirmed; Dispatch lists them so staff know why a customer is missing. */
export async function listPaymentHeld(db: Db, date: string): Promise<PaymentHeldRow[]> {
  const rows = await db
    .select({
      deliveryPublicId: s.deliveries.publicId,
      orderPublicId: s.orders.publicId,
      customerName: s.orders.fullName,
      phone: s.users.phone,
      paymentStatus: s.payments.status,
      amount: s.payments.amount,
      reference: s.payments.reference,
    })
    .from(s.deliveries)
    .innerJoin(s.orders, eq(s.deliveries.orderId, s.orders.id))
    .innerJoin(s.payments, eq(s.payments.orderId, s.orders.id))
    .leftJoin(s.users, eq(s.orders.userId, s.users.id))
    .where(and(eq(s.deliveries.deliveryDate, date), eq(s.deliveries.status, "scheduled"), eq(s.orders.status, "active"), paymentStatusIn(PENDING), planPaymentSql))
    .orderBy(s.orders.fullName);
  return rows as unknown as PaymentHeldRow[];
}
