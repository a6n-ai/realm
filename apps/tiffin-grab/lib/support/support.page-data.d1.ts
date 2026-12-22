import { AuthError, ForbiddenError, NotFoundError } from "@foundry/commons";
import type { Db } from "@/db/d1/client";
import { getSupportHoursD1 } from "@/lib/settings/config.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { supportHoursView } from "@/lib/support/support-hours";
import { withAttachmentViews } from "@/lib/wire/attachments.d1";
import { getCustomerDashboard } from "@/lib/wire/customers.d1";
import { ticketsService } from "@/lib/wire/tickets.d1";
import { shapeOrderOptions, shapeSupportList, shapeSupportThread } from "./support.shape";

export async function loadSupportHoursViewD1(db: Db) {
  const [{ timezone }, hours] = await Promise.all([getAppSettingsD1(db), getSupportHoursD1(db)]);
  return supportHoursView(hours, timezone);
}

export async function supportListDataD1(db: Db, userId: string) {
  const [{ timezone }, rows] = await Promise.all([getAppSettingsD1(db), ticketsService.listForCustomer(userId)]);
  return shapeSupportList(timezone, rows);
}

/** The plans a new ticket can be linked to, and what a delivery card's "Need help?" link preselects. */
export async function supportOrderOptionsD1(sessionUserId: string, query: { orderId?: string; date?: string }) {
  const dashboard = await getCustomerDashboard(sessionUserId);
  return shapeOrderOptions(dashboard.orders, query);
}

/** One thread for whoever may see the ticket; null for anyone else, as for an unknown id. */
export async function supportThreadDataD1(db: Db, publicId: string) {
  let ticket;
  let rows;
  try {
    ticket = await ticketsService.readAccessible(publicId);
    rows = await ticketsService.listMessages(publicId);
  } catch (e) {
    if (e instanceof NotFoundError || e instanceof ForbiddenError || e instanceof AuthError) return null;
    throw e;
  }
  const [{ timezone }, hours, messages] = await Promise.all([getAppSettingsD1(db), loadSupportHoursViewD1(db), withAttachmentViews(rows, `tickets/${ticket.publicId}`)]);
  return shapeSupportThread(ticket, messages, timezone, hours);
}

export type SupportOrderOptions = Awaited<ReturnType<typeof supportOrderOptionsD1>>;

export type SupportThreadData = NonNullable<Awaited<ReturnType<typeof supportThreadDataD1>>>;
