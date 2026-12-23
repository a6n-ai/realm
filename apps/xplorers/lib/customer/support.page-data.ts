import { AuthError, ForbiddenError, NotFoundError } from "@foundry/commons";
import { getAppClock } from "@/lib/services/app-settings.service";
import { bookingsService } from "@/lib/services/bookings.service";
import { attachmentHref } from "@/lib/services/ticket-attachments";
import { ticketsService } from "@/lib/services/tickets.service";
import { formatSessionDay } from "@/lib/sessions/format";
import { notFound } from "@/lib/web/navigation";

export async function supportPageData(userPublicId: string, userId: bigint, bookingId: string | undefined) {
  const [bookings, { timezone }, tickets] = await Promise.all([
    bookingsService.listForUser(userPublicId),
    getAppClock(),
    ticketsService.listForCustomer(userId),
  ]);
  const bookingOptions = bookings.map((b) => ({ value: b.publicId, label: `${b.sessionTitle} · ${formatSessionDay(b.startsAt, timezone)}` }));
  return {
    bookingOptions,
    preselected: bookingId && bookingOptions.some((o) => o.value === bookingId) ? bookingId : undefined,
    tickets: tickets.map((t) => ({ publicId: t.publicId, subject: t.subject, category: t.category, status: t.status, createdAt: t.createdAt })),
    timezone,
  };
}

export async function ticketPageData(id: string) {
  let ticket;
  let rawMessages;
  try {
    // read() returns any ticket by id; the access check comes first so nothing of a foreign ticket is read further.
    await ticketsService.assertReadable(id);
    [ticket, rawMessages] = await Promise.all([ticketsService.read(id), ticketsService.listMessages(id)]);
  } catch (e) {
    if (e instanceof NotFoundError || e instanceof ForbiddenError || e instanceof AuthError) notFound();
    throw e;
  }
  const { timezone } = await getAppClock();
  const messages = await Promise.all(
    rawMessages.map(async (m) => ({
      publicId: m.publicId,
      authorType: m.authorType,
      body: m.body,
      createdAt: m.createdAt,
      attachments: m.attachments
        ? await Promise.all(m.attachments.map(async (a) => ({ thumbUrl: a.thumbUrl, name: a.name, href: await attachmentHref(a) })))
        : null,
    })),
  );
  return {
    ticket: { publicId: ticket.publicId, subject: ticket.subject, status: ticket.status, category: ticket.category, subcategory: ticket.subcategory, createdAt: ticket.createdAt },
    messages,
    timezone,
  };
}
