import { humanDate } from "@/lib/deliveries/view";
import { cutoffTime } from "@/lib/deliveries/view/cutoff";

/** The sentence customers are sent, and the one the Change cutoff dialog previews. */
export function cutoffMessage({ hour, fromDate, untilDate }: { hour: number; fromDate: string; untilDate: string | null }): string {
  const time = cutoffTime(hour);
  if (!untilDate) return `From ${humanDate(fromDate)}, changes close at ${time} the day before each delivery.`;
  if (untilDate === fromDate) return `For deliveries on ${humanDate(fromDate)}, changes close at ${time} the day before.`;
  return `For deliveries from ${humanDate(fromDate)} to ${humanDate(untilDate)}, changes close at ${time} the day before.`;
}
