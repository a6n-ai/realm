"use server";

import { redirect } from "@/lib/web/navigation";
import { revalidatePath } from "@/lib/web/cache";
import { ValidationError } from "@foundry/commons";
import { currentUserId } from "@/lib/services/session-user.d1";
import { ownedOrderId } from "@/lib/account/customer.d1";
import type { TicketCategory } from "@/lib/support/tickets.service.d1";
import { ticketsService } from "@/lib/wire/tickets.d1";
import { uploadAttachments } from "@/lib/wire/attachments.d1";
import { isTicketCategory, isValidPair } from "@/lib/support/ticket-taxonomy";
import { runAction, type ActionResult } from "@/lib/actions/action-result";

export async function createTicket(form: FormData): Promise<void> {
  const subject = String(form.get("subject") ?? "").trim();
  const body = String(form.get("body") ?? "").trim();
  const categoryRaw = String(form.get("category") ?? "").trim();
  const subcategoryRaw = String(form.get("subcategory") ?? "").trim();
  const orderPublicId = String(form.get("orderPublicId") ?? "").trim() || undefined;

  // Validate the pair, not each half: two real values from different categories would poison the two-level analytics.
  if (!isTicketCategory(categoryRaw)) {
    throw new ValidationError("Invalid category");
  }
  if (!isValidPair(categoryRaw, subcategoryRaw)) {
    throw new ValidationError("Invalid sub-category for the chosen category");
  }
  const category = categoryRaw as TicketCategory;
  const subcategory = subcategoryRaw;

  // Scoped to the current customer so a ticket can never be pinned to someone else's order.
  let orderId: string | undefined;
  if (orderPublicId) {
    const userId = await currentUserId();
    if (userId != null) {
      orderId = await ownedOrderId(orderPublicId, userId);
    }
  }

  // Create first so upload paths can use the ticket public id, then attach images
  // to the opening customer message (same storage as reply attachments).
  const ticket = await ticketsService.create({
    subject,
    category,
    subcategory,
    body,
    ...(orderId != null ? { orderId } : {}),
  });

  const attachments = await uploadAttachments(
    ticket.publicId,
    form.getAll("attachment"),
    form.getAll("attachment_thumb"),
  );
  if (attachments.length > 0) {
    await ticketsService.setOpeningAttachments(ticket.publicId, attachments);
  }

  revalidatePath("/me/support");
  redirect(`/me/support/${ticket.publicId}`);
}

export async function replyTicket(ticketId: string, form: FormData): Promise<void> {
  // A server action is a public endpoint: refuse before anything is stored under the ticket.
  await ticketsService.assertCanReply(ticketId);
  const body = String(form.get("body") ?? "");
  const attachments = await uploadAttachments(
    ticketId,
    form.getAll("attachment"),
    form.getAll("attachment_thumb"),
  );
  await ticketsService.reply(ticketId, body, attachments);
  revalidatePath(`/me/support/${ticketId}`);
  revalidatePath("/me/support");
}

export async function rateTicket(ticketId: string, stars: number, note: string): Promise<ActionResult> {
  return runAction(async () => {
    await ticketsService.rate(ticketId, stars, note);
    revalidatePath(`/me/support/${ticketId}`);
    return "Thanks for the feedback!";
  });
}
