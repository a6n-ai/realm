// Swaps one delivery's categories. The logic already lives on the calendar (lib/deliveries/calendar/swaps.ts: one lease, one guarded batch);
// this keeps the Postgres service's call shape and wires the menu facts from D1.
import type { Db } from "@/db/d1/client";
import { applyDeliverySwap as applyOnCalendar, removeDeliverySwap as removeOnCalendar } from "@/lib/deliveries/calendar/swaps";
import { d1SwapEnv } from "./swap-env.d1";

export async function applyDeliverySwap(
  db: Db,
  deliveryId: string,
  fromCategory: string,
  toCategory: string,
  fromPicks: number,
  actorId: string | null,
  /** Eating day (ISO) the swap is for; must be one the trip covers. Omitted = the trip's own date. */
  forDate?: string,
  /** Base composition row of fromCategory given up (Sabzi 8oz = 1). Omitted = the leading row(s). */
  fromRow?: number | null,
  now?: number,
): Promise<void> {
  return applyOnCalendar(db, deliveryId, fromCategory, toCategory, fromPicks, actorId, d1SwapEnv(db), { forDate, fromRow, now });
}

export async function removeDeliverySwap(db: Db, deliveryId: string, appliedSwapId: string, actorId: string | null, forDate?: string, now?: number): Promise<void> {
  return removeOnCalendar(db, deliveryId, appliedSwapId, actorId, d1SwapEnv(db), { forDate, now });
}
