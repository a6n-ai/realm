import { ValidationError } from "@foundry/commons";
import { offeredLengths, startTimes } from "@/lib/pricing/resolve";
import { getAppClock, getDefaultPrices } from "@/lib/services/app-settings.service";
import { childrenService } from "@/lib/services/children.service";
import { paymentsService } from "@/lib/services/payments.service";
import { studioSessionsService } from "@/lib/services/studio-sessions.service";
import { seatsDuring } from "@/lib/services/booking-policy";
import { walletService } from "@/lib/services/wallet.service";
import { monthGrid } from "@/lib/sessions/calendar";
import { isRealDay, MAX_RANGE_DAYS, parseRange, toCalendarSessions } from "@/lib/sessions/calendar-events";
import { loadPublicClasses } from "@/lib/sessions/public";
import { formatSessionDay } from "@/lib/sessions/format";
import { addDayKey, dayKey } from "@/lib/sessions/timezone";

export type BookSearch = { session?: string; class?: string; from?: string; to?: string; date?: string };
export type BookNotice = "closed" | "enquiry" | "no-price" | "full";

export async function bookPageData(sp: BookSearch) {
  const { timezone: timeZone, currency } = await getAppClock();

  if (sp.session) {
    const occ = await studioSessionsService.getPublished(sp.session).catch((err) => {
      if (err instanceof ValidationError) return null;
      throw err;
    });
    if (!occ) return { kind: "notice" as const, notice: "closed" as BookNotice, classTitle: "" };
    if (occ.bookingType !== "bookable") return { kind: "notice" as const, notice: "enquiry" as BookNotice, classTitle: occ.title };
    const windowMinutes = (occ.endsAt.getTime() - occ.startsAt.getTime()) / 60_000;
    const lengths = offeredLengths(occ.pricing, await getDefaultPrices(), windowMinutes);
    if (lengths.length === 0) return { kind: "notice" as const, notice: "no-price" as BookNotice, classTitle: "" };
    const [kids, rails, rate, reserved] = await Promise.all([
      childrenService.listMine(),
      paymentsService.enabledRails(),
      walletService.walletRate(),
      studioSessionsService.reservedTimes(occ.occurrencePublicId),
    ]);
    const pricing = occ.pricing;
    const now = Date.now();
    const openStarts = startTimes(occ.startsAt, occ.endsAt, lengths[0]!).filter(
      (d) => d.getTime() > now && seatsDuring(reserved, d, new Date(d.getTime() + lengths[0]! * 60_000)) < occ.capacity,
    );
    if (openStarts.length === 0) return { kind: "notice" as const, notice: "full" as BookNotice, classTitle: "" };
    return {
      kind: "wizard" as const,
      occurrencePublicId: occ.occurrencePublicId,
      session: {
        occurrencePublicId: occ.occurrencePublicId,
        classPublicId: occ.publicId,
        title: occ.title,
        occursOn: occ.occursOn,
        startsAt: occ.startsAt.toISOString(),
        endsAt: occ.endsAt.toISOString(),
        dayLabel: formatSessionDay(occ.startsAt, timeZone),
        remaining: occ.remaining,
        ageMin: occ.ageMin,
        ageMax: occ.ageMax,
        ageWaiver: occ.ageWaiver,
      },
      options: {
        mode: pricing.mode,
        lengths,
        options: pricing.options,
        extension: pricing.extension ? { stepMinutes: pricing.extension.stepMinutes } : null,
        adultsFree: pricing.adults.free,
        extraAdults: pricing.adults.extraPrice !== null,
        startTimes: openStarts.map((d) => d.toISOString()),
      },
      initialChildren: kids.map((k) => ({ publicId: k.publicId, name: k.name, dateOfBirth: k.dateOfBirth })),
      timeZone,
      currency,
      rails: rails.map((r) => ({ id: r.id, label: r.label })),
      coinsAvailable: rate !== null,
      backHref: `/me/book?class=${occ.publicId}`,
    };
  }

  const classes = (await loadPublicClasses()).filter((c) => c.bookingType === "bookable");
  const picked = classes.find((c) => c.publicId === sp.class);
  if (!picked) return { kind: "pick" as const, classes };

  const today = dayKey(new Date(), timeZone);
  const grid = monthGrid(today.slice(0, 7));
  const { from, to } = parseRange(sp.from, sp.to, { from: grid[0]!.date, to: grid.at(-1)!.date });
  const now = Date.now();
  const mine = (r: { classPublicId: string; startsAt: Date }) => r.classPublicId === picked.publicId && r.startsAt.getTime() > now;
  const [rows, upcoming] = await Promise.all([
    studioSessionsService.listRange(from, to, { publicOnly: true }).then((r) => r.filter(mine)),
    // The phone list is not tied to the calendar's range, so it can always reach the next dates.
    studioSessionsService.listRange(today, addDayKey(today, MAX_RANGE_DAYS), { publicOnly: true }).then((r) => r.filter(mine)),
  ]);
  return {
    kind: "calendar" as const,
    title: picked.title,
    upcoming: upcoming.map((r) => ({ publicId: r.publicId, startsAt: r.startsAt, remaining: r.remaining })),
    sessions: toCalendarSessions(rows),
    defaultDate: isRealDay(sp.date) ? sp.date : today,
    timeZone,
    from,
    to,
  };
}
