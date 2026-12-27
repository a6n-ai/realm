import { shortDate } from "../../components/orders/format";
import type { DeliveryRow, OrderDetail } from "./service";

/** What staff need to know about one day: where it moved, and why its controls are missing. */
export function dayNotes(o: OrderDetail, day: DeliveryRow, now: number, canUpdate: boolean): string[] {
  const out: string[] = [];
  const replacement = o.deliveries.find((d) => d.makeupFor === day.id);
  const original = o.deliveries.find((d) => d.id === day.makeupFor);
  if (day.holidayId) out.push(day.holidayName ? `Kitchen closed for ${day.holidayName}.` : "Kitchen closed.");
  if (replacement) out.push(`Moved to ${shortDate(replacement.date)}.`);
  if (original) out.push(`Added for ${shortDate(original.date)}.`);
  if (!canUpdate) out.push("You can view this order but not change it.");
  else if (o.status === "cancelled") out.push("The order is cancelled.");
  else if (o.status !== "active") out.push("The order has not started yet.");
  else if (day.holidayId) out.push("A closed day cannot be changed.");
  else if (now >= day.cutoffAt) out.push("The cut-off has passed, so this day can no longer be changed.");
  return out;
}
