import { foodCategoryRef } from "@/lib/catalog/food-category-ref";
import { loadDayDeliveries } from "@/lib/deliveries/day-deliveries";
import { effectiveAddress } from "@/lib/deliveries/row-state";
import { loadTripDetails, stopNotes } from "@/lib/optimoroute/trip-notes";
import { caravanClient } from "./client";
import { toDeliveryInput, type CaravanRow } from "./map";

// Only TiffinGrab's own deliveries are ever removed; hand-made and CSV ones in Caravan stay.
const OWN_PREFIX = "dlv_";

export type SyncResult = { date: string; sent: number; removed: number; refused: { externalId: string; error: string }[] };

/** Same scheduled-deliveries read as buildDispatchRows; `only` limits it to those delivery public ids. */
export async function loadCaravanRows(date: string, only?: string[]): Promise<CaravanRow[]> {
  const all = await loadDayDeliveries(date);
  const rows = only ? all.filter((r) => only.includes(r.delivery.publicId)) : all;
  const trips = await loadTripDetails(rows);
  const nameOf = new Map((await foodCategoryRef()).map((c) => [c.key, c.name]));
  return rows.map((row) => {
    const trip = trips.get(row.delivery.id)!;
    const address = effectiveAddress(row.delivery, row.order);
    return {
      deliveryPublicId: row.delivery.publicId,
      orderPublicId: row.order.publicId,
      date,
      category: nameOf.get(row.foodCategory) ?? row.foodCategory,
      name: address.fullName,
      phone: row.customerPhone ?? null,
      email: row.customerEmail ?? null,
      addressLine: address.addressLine,
      addressUnit: address.addressUnit ?? null,
      city: address.city,
      postalCode: address.postalCode,
      // The unit and drop-off travel in their own fields, so they stay out of the notes (stopNotes would repeat both).
      notes: stopNotes(null, address.deliveryInstructions?.trim() || null, trip),
      dropOff: row.dropOff,
      units: trip.units,
    };
  });
}

/** Lists what Caravan holds, sends the day, then removes TiffinGrab deliveries no longer scheduled. Safe to repeat. */
export async function syncDay(date: string, now: number = Math.floor(Date.now() / 1000), only?: string[]): Promise<SyncResult> {
  const client = caravanClient();
  const held = await client.listDeliveries(date);
  if (!held.ok) throw new Error(held.error);

  const rows = await loadCaravanRows(date, only);
  const result: SyncResult = { date, sent: 0, removed: 0, refused: [] };

  if (rows.length > 0) {
    const put = await client.putDeliveries(rows.map((r) => toDeliveryInput(r, now)));
    if (!put.ok) throw new Error(put.error);
    for (const r of put.data) {
      if (r.result === "saved" || r.result === "unchanged") result.sent++;
      else if (r.result === "invalid") result.refused.push({ externalId: r.externalId, error: r.error ?? "Refused" });
    }
  }

  if (only) return result;

  const scheduled = new Set(rows.map((r) => r.deliveryPublicId));
  const stale = held.data.map((d) => d.externalId).filter((id) => id.startsWith(OWN_PREFIX) && !scheduled.has(id));
  if (stale.length > 0) {
    const removal = await client.removeDeliveries(stale.map((externalId) => ({ externalId, revision: now })));
    if (!removal.ok) throw new Error(removal.error);
    result.removed = removal.data.filter((r) => r.result === "removed").length;
  }
  return result;
}
