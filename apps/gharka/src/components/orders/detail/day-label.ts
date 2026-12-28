import type { DeliveryRow } from "../../../lib/orders/service";

/** What one delivery day is now, in words. A day past its cut-off is cooking until the date passes. */
export function dayLabel(d: DeliveryRow, today: string, now: number): string {
  if (d.holidayId) return "Kitchen closed";
  if (d.status === "paused") return "Paused";
  if (d.status === "cancelled") return "Cancelled";
  if (d.date === today) return "Today";
  if (now >= d.cutoffAt) return d.date < today ? "Delivered" : "Cooking";
  return d.makeupFor ? "Added" : "Scheduled";
}

/** Which of the day's three steps is in progress (3 = all past), or null for a day that will not be delivered.
 *  Worked out from dates only: nothing records whether a delivery went out or arrived. */
export function dayStep(d: DeliveryRow, today: string, now: number): number | null {
  if (d.holidayId || d.status === "paused" || d.status === "cancelled") return null;
  if (d.date < today) return 3;
  if (d.date === today) return 2;
  return now >= d.cutoffAt ? 1 : 0;
}
