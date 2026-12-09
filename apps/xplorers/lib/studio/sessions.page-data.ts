import { Role } from "@foundry/commons";
import { parseFilterState } from "@foundry/design-system";
import { parseSort } from "@foundry/design-system/list-sort";
import { getSession } from "@/lib/auth/session";
import { bookingsService } from "@/lib/services/bookings.service";
import { paymentsService } from "@/lib/services/payments.service";
import { studioSessionsService } from "@/lib/services/studio-sessions.service";
import { monthGrid } from "@/lib/sessions/calendar";
import { isRealDay, parseRange, toCalendarSessions } from "@/lib/sessions/calendar-events";
import { formatClassClock, formatSessionDay } from "@/lib/sessions/format";
import { addDayKey, dayKey, toZonedLocal } from "@/lib/sessions/timezone";
import { can } from "@/lib/studio/can";
import { SESSION_FACETS, SESSION_SORT_COLUMNS } from "@/lib/studio/list-spec";
import type { StudioSearch } from "@/lib/studio/search";
import { sessionRows } from "@/lib/studio/session-rows";
import { notFound, redirect } from "@/lib/web/navigation";

export async function sessionsPageData(sp: StudioSearch) {
  const [canCreate, canWrite, timeZone] = await Promise.all([
    can({ studioSession: ["create"] }),
    can({ studioSession: ["update"] }),
    studioSessionsService.timezone(),
  ]);

  if (sp.view !== "list") {
    const today = dayKey(new Date(), timeZone);
    const grid = monthGrid(today.slice(0, 7));
    const { from, to } = parseRange(sp.from, sp.to, { from: grid[0]!.date, to: grid.at(-1)!.date });
    const rows = await studioSessionsService.listRange(from, to, { publicOnly: false });
    const thisMonday = addDayKey(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
    return {
      view: "calendar" as const,
      canCreate,
      sessions: toCalendarSessions(rows),
      calendarView: sp.view === "week" ? ("week" as const) : ("month" as const),
      date: isRealDay(sp.date) ? sp.date : today,
      from,
      to,
      timeZone,
      copyWeek: canCreate ? { fromMonday: addDayKey(thisMonday, -7), toMonday: thisMonday } : null,
    };
  }

  const sort = parseSort(sp, SESSION_SORT_COLUMNS, { column: "occursOn", dir: "desc" });
  const { condition, page } = parseFilterState(SESSION_FACETS, sp);
  const result = await studioSessionsService.querySessions(condition, page, sort, { timeZone });
  return {
    view: "list" as const,
    canCreate,
    canWrite,
    rows: sessionRows(result.items, timeZone),
    total: result.total,
    page: page.page,
    size: page.size,
    sort,
    spec: SESSION_FACETS,
  };
}

export async function newSessionPageData(sp: { date?: string; class?: string }) {
  const options = await studioSessionsService.listClassOptions();
  return {
    defaultClassId: sp.class,
    defaultDate: sp.date,
    classes: options.map((item) => ({ publicId: item.publicId, title: item.title, capacity: item.capacity, timeLabel: item.scheduleLine ?? "" })),
  };
}

export async function sessionDetailPageData(id: string) {
  if (id.startsWith("stn")) redirect(`/dashboard/classes/${id}`);
  const [timeZone, canWrite, canCancel, session] = await Promise.all([
    studioSessionsService.timezone(),
    can({ studioSession: ["update"] }),
    can({ booking: ["cancel"] }),
    getSession(),
  ]);
  // The Payments area is admin-only, so session payments are too: not queried, not sent, for anyone else.
  const seePayments = session?.user.role === Role.ADMIN;
  const row = await studioSessionsService.readOccurrence(id, timeZone).catch(() => null);
  if (!row || row.archived) notFound();
  // Price tables are only for someone who may edit the session.
  const [pricing, payRows, bookingRows] = await Promise.all([
    canWrite ? studioSessionsService.readPricing(row.publicId) : null,
    seePayments ? paymentsService.listForOccurrence(row.publicId) : [],
    bookingsService.listForOccurrence(row.publicId),
  ]);
  const clock = formatClassClock(row.startsAt, row.endsAt, timeZone);
  return {
    publicId: row.publicId,
    classPublicId: row.classPublicId,
    title: row.title,
    subtitle: `${formatSessionDay(row.startsAt, timeZone)} · ${clock}`,
    clock,
    occursOn: row.occursOn,
    remaining: row.remaining,
    capacity: row.capacity,
    published: row.published,
    location: row.location,
    canWrite,
    canCancel,
    edit: pricing
      ? {
          publicId: row.publicId,
          occursOn: row.occursOn,
          startsAtLocal: toZonedLocal(row.startsAt, timeZone),
          endsAtLocal: toZonedLocal(row.endsAt, timeZone),
          capacity: row.capacity,
          prices: pricing.prices,
          inherited: pricing.inherited,
          pricing: pricing.pricing,
          cancelled: pricing.cancelled,
        }
      : null,
    bookings: bookingRows.map((b) => ({
      publicId: b.publicId,
      family: b.family,
      children: b.children,
      seats: b.seats,
      status: b.status,
      paymentStatus: b.paymentStatus,
    })),
    payments: payRows.map((pay) => ({
      publicId: pay.publicId,
      currency: pay.currency,
      amount: pay.amount,
      method: pay.method,
      status: pay.status,
      bookingPublicId: pay.bookingPublicId,
      seats: pay.seats,
      discountLabel: pay.pricing?.discountTotal ? pay.pricing.adjustments.map((x) => x.code ?? x.name).join(", ") : null,
      discountTotal: pay.pricing?.discountTotal ? pay.pricing.discountTotal.toFixed(2) : null,
    })),
  };
}
