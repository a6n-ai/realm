import { ValidationError } from "@foundry/commons";
import type { Db } from "@/db/d1/client";
import { foodCategoryRef } from "@/lib/catalog/food-category-ref.d1";
import { d1CalendarDeps } from "@/lib/deliveries/calendar/deps.d1";
import { loadDayDeliveries } from "@/lib/deliveries/day-deliveries.d1";
import { effectiveAddress } from "@/lib/deliveries/row-state.d1";
import { stopNotes } from "@/lib/optimoroute/trip-notes.pure";
import { loadTripDetailsD1 } from "@/lib/optimoroute/trip-notes.d1";
import type { Visible } from "@/lib/tenant/org-scope.d1";
import { caravanClient } from "./client";
import { toDeliveryInput, type CaravanRow } from "./map";

// Only TiffinGrab's own deliveries are ever removed; hand-made and CSV ones in Caravan stay.
const OWN_PREFIX = "dlv_";

// Only an AppError's message reaches the operator; a plain Error reads as "Unable to complete request".
function refusal(failed: { status: number; error: string }): ValidationError {
  return new ValidationError(failed.status === 401 ? "Caravan no longer accepts the API key. Update it in Settings > Integrations." : failed.error);
}

export type SyncResult = { date: string; sent: number; removed: number; refused: { externalId: string; error: string }[] };

/** Same scheduled-deliveries read as buildDispatchRows, limited to the clients the caller sees. */
export async function loadCaravanRows(db: Db, date: string, visible: Visible): Promise<CaravanRow[]> {
  const rows = await loadDayDeliveries(db, date, visible);
  const trips = await loadTripDetailsD1(db, d1CalendarDeps(db), rows);
  const nameOf = new Map((await foodCategoryRef(db)).map((c) => [c.key, c.name]));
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

/**
 * Lists what Caravan holds, sends the day, then removes TiffinGrab deliveries no longer scheduled. Safe to repeat. A viewer who sees only
 * some clients sends theirs and removes nothing: the stale list would include the other clients' stops.
 */
export async function syncDay(db: Db, date: string, visible: Visible, now: number = Math.floor(Date.now() / 1000)): Promise<SyncResult> {
  const client = await caravanClient();
  const held = await client.listDeliveries(date);
  if (!held.ok) throw refusal(held);

  const rows = await loadCaravanRows(db, date, visible);
  const result: SyncResult = { date, sent: 0, removed: 0, refused: [] };

  if (rows.length > 0) {
    const put = await client.putDeliveries(rows.map((r) => toDeliveryInput(r, now)));
    if (!put.ok) throw refusal(put);
    for (const r of put.data) {
      if (r.result === "saved" || r.result === "unchanged") result.sent++;
      else if (r.result === "invalid") result.refused.push({ externalId: r.externalId, error: r.error ?? "Refused" });
    }
  }

  if (visible !== "all") return result;

  const scheduled = new Set(rows.map((r) => r.deliveryPublicId));
  const stale = held.data.map((d) => d.externalId).filter((id) => id.startsWith(OWN_PREFIX) && !scheduled.has(id));
  if (stale.length > 0) {
    const removal = await client.removeDeliveries(stale.map((externalId) => ({ externalId, revision: now })));
    if (!removal.ok) throw refusal(removal);
    result.removed = removal.data.filter((r) => r.result === "removed").length;
  }
  return result;
}
