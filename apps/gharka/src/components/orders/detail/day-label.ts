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
