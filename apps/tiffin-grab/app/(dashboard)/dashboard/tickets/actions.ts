"use server";

import { db } from "@/db/d1/client";
import { currentUserId } from "@/lib/services/session-user.d1";
import { setSupportHoursD1 } from "@/lib/settings/config.d1";
import type { ActionResult } from "@/lib/actions/action-result";
import { staffAction, type StaffActionOpts } from "@/lib/actions/staff-action.d1";
import {
  ticketsService,
  type TicketPriority,
  type TicketStatus,
} from "@/lib/wire/tickets.d1";
import { uploadAttachments } from "@/lib/wire/attachments.d1";
import type { TicketCategoryValue } from "@/lib/support/ticket-taxonomy";

const TICKET_WRITE = { ticket: ["write"] };

const ticketOpts = (ticketId: string, extra: readonly string[] = []): StaffActionOpts =>
  ({ guard: TICKET_WRITE, revalidate: ["/dashboard/tickets", `/dashboard/tickets/${ticketId}`, ...extra] });

export async function setStatus(
  ticketId: string,
  toStatus: TicketStatus,
): Promise<ActionResult<{ previous: TicketStatus }>> {
  return staffAction(ticketOpts(ticketId), async () => {
    const { previous } = await ticketsService.changeStatus(ticketId, toStatus);
    return { previous: previous as TicketStatus };
  });
}

export async function assignOwner(ticketId: string, ownerId: string): Promise<ActionResult> {
  return staffAction(ticketOpts(ticketId), async () => {
    await ticketsService.assign(ticketId, ownerId);
  });
}

export async function setPriority(ticketId: string, priority: TicketPriority): Promise<ActionResult> {
  return staffAction(ticketOpts(ticketId), async () => {
    await ticketsService.setPriority(ticketId, priority);
  });
}

export async function setCategory(
  ticketId: string,
  category: TicketCategoryValue,
  subcategory: string,
): Promise<ActionResult> {
  // Complaints analytics group by these columns; refresh so corrected buckets show up.
  return staffAction(ticketOpts(ticketId, ["/dashboard/analytics/complaints"]), async () => {
    await ticketsService.setCategory(ticketId, category, subcategory);
  });
}

export async function replyTicket(ticketId: string, form: FormData): Promise<ActionResult> {
  return staffAction(ticketOpts(ticketId), async () => {
    // Refuse another client's ticket before writing files into its folder.
    await ticketsService.readForStaff(ticketId);
    const body = String(form.get("body") ?? "");
    const attachments = await uploadAttachments(
      ticketId,
      form.getAll("attachment"),
      form.getAll("attachment_thumb"),
    );
    await ticketsService.reply(ticketId, body, attachments);
  });
}

export async function saveSupportHours(input: unknown): Promise<ActionResult> {
  return staffAction(
    { guard: { settings: ["write"] }, revalidate: ["/dashboard/tickets", ["/me/support", "layout"]] },
    async () => {
      await setSupportHoursD1(db, input, await currentUserId());
    },
  );
}
