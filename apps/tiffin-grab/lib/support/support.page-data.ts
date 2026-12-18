import { AuthError, ForbiddenError, NotFoundError } from "@foundry/commons";
import { getCustomerDashboard } from "@/lib/services/customers.service";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { loadSupportHoursView } from "@/lib/support/support-hours.page-data";
import { withAttachmentViews } from "@/lib/support/ticket-attachments";
import { ticketsService } from "@/lib/support/tickets.service";
import { shapeOrderOptions, shapeSupportList, shapeSupportThread } from "./support.shape";

export async function supportListData(userId: bigint) {
  const [{ timezone }, rows] = await Promise.all([getAppSettings(), ticketsService.listForCustomer(userId)]);
  return shapeSupportList(timezone, rows);
}

/** The plans a new ticket can be linked to, and what a delivery card's "Need help?" link preselects. */
export async function supportOrderOptions(sessionUserId: string, query: { orderId?: string; date?: string }) {
  const dashboard = await getCustomerDashboard(sessionUserId);
  return shapeOrderOptions(dashboard.orders, query);
}
export type SupportOrderOptions = Awaited<ReturnType<typeof supportOrderOptions>>;

/** One thread for whoever may see the ticket; null for anyone else, as for an unknown id. */
export async function supportThreadData(publicId: string) {
  let ticket;
  let rows;
  try {
    ticket = await ticketsService.readAccessible(publicId);
    rows = await ticketsService.listMessages(publicId);
  } catch (e) {
    if (e instanceof NotFoundError || e instanceof ForbiddenError || e instanceof AuthError) return null;
    throw e;
  }
  const [{ timezone }, hours, messages] = await Promise.all([getAppSettings(), loadSupportHoursView(), withAttachmentViews(rows, `tickets/${ticket.publicId}`)]);
  return shapeSupportThread(ticket, messages, timezone, hours);
}
export type SupportThreadData = NonNullable<Awaited<ReturnType<typeof supportThreadData>>>;
