export type TicketChange = "customer_message" | "staff_reply" | "note" | "customer_said" | "status" | "meta" | "rating";

export function ticketChannels(change: TicketChange, ids: { ticketId: string; organizationId: string; customerUserId: string | null }): string[] {
  const channels = [`ticket:${ids.ticketId}`, `tickets:${ids.organizationId}`];
  if ((change === "staff_reply" || change === "status") && ids.customerUserId) channels.push(`notify:${ids.customerUserId}`);
  return channels;
}
