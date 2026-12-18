import type { ticketPriority } from "@/db/d1/schema/tickets";

export type TicketPriorityValue = (typeof ticketPriority.enumValues)[number];

/**
 * Stored values are low/normal/high/urgent; staff and reporting call them Low/Medium/High/Critical. Relabelled here,
 * not migrated.
 */
export const PRIORITY_LABEL: Record<TicketPriorityValue, string> = {
  low: "Low",
  normal: "Medium",
  high: "High",
  urgent: "Critical",
};

export const PRIORITY_ORDER: TicketPriorityValue[] = ["urgent", "high", "normal", "low"];

export const PRIORITY_OPTIONS = PRIORITY_ORDER.map((value) => ({ value, label: PRIORITY_LABEL[value] }));

export function priorityLabel(value: string): string {
  return PRIORITY_LABEL[value as TicketPriorityValue] ?? value;
}
