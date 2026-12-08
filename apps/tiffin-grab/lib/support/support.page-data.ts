import { AuthError, ForbiddenError, NotFoundError } from "@foundry/commons";
import { parseIsoDate } from "@/lib/dates/iso-date";
import { humanDate } from "@/lib/deliveries/view";
import { getCustomerDashboard } from "@/lib/services/customers.service";
import { getAppSettings } from "@/lib/settings";
import { loadSupportHoursView } from "@/lib/support/support-hours.page-data";
import { withAttachmentViews } from "@/lib/support/ticket-attachments";
import { ticketsService } from "@/lib/support/tickets.service";

// Rows are picked field by field: priority, owner and the other internal ids never reach a customer's browser.

export async function supportListData(userId: bigint) {
  const [{ timezone }, rows] = await Promise.all([getAppSettings(), ticketsService.listForCustomer(userId)]);
  return { timezone, tickets: rows.map(({ publicId, status, category, subject, createdAt }) => ({ publicId, status, category, subject, createdAt })) };
}

/** The plans a new ticket can be linked to, and what a delivery card's "Need help?" link preselects. */
export async function supportOrderOptions(sessionUserId: string, { orderId, date }: { orderId?: string; date?: string }) {
  const dashboard = await getCustomerDashboard(sessionUserId);
  const orders = dashboard.orders.map((o) => ({ value: o.publicId, label: [o.deploymentId, o.planName, o.mealSizeName].filter(Boolean).join(" · ") }));
  // Only an order of this customer preselects; only a real YYYY-MM-DD becomes the subject.
  const preselected = orderId && orders.some((o) => o.value === orderId) ? orderId : undefined;
  const day = preselected ? parseIsoDate(date) : null;
  return { orders, defaultOrderId: preselected, defaultSubject: day ? `Delivery on ${humanDate(day)}` : undefined };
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
  const { subject, status, category, subcategory, createdAt, rating, ratingNote } = ticket;
  return {
    ticket: { publicId: ticket.publicId, subject, status, category, subcategory, createdAt, rating, ratingNote },
    messages: messages.map((m) => ({ publicId: m.publicId, authorType: m.authorType, body: m.body, createdAt: m.createdAt, attachments: m.attachments })),
    timezone,
    hours,
  };
}

export type SupportThreadData = NonNullable<Awaited<ReturnType<typeof supportThreadData>>>;
