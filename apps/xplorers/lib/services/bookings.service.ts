import { ValidationError } from "@foundry/commons";
import { findMethod, providerFor } from "@foundry/payments";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db/d1/client";
import { atomic, guard, inList, retryOnConflict, type Write } from "@/db/d1/atomic";
import { makePublicId } from "@foundry/database";
import {
  bookingChildren,
  bookings,
  children,
  couponRedemptions,
  coupons,
  payments,
  studioSessionOccurrences,
  studioSessions,
  users,
} from "@/db/d1/schema";
import { priceBooking, toPricing, type BookingQuote, type CodeError } from "@/lib/discounts/quote";
import { ageOn, checkAge } from "@/lib/children/age";
import { quoteBooking } from "@/lib/pricing/quote";
import type { BookingChoice, Quote } from "@/lib/pricing/types";
import { getAppClock, getDefaultPrices, getDiscountSettings, getPaymentConfig } from "./app-settings.service";
import { assertCanBook, remainingSeats, RESERVED_BOOKING_STATUSES, seatsDuring } from "./booking-policy";
import { discountsService } from "./discounts.service";
import { ledgerService } from "./ledger.service";
import { spendBookingCoins, takeBackBookingCoins, walletService } from "./wallet.service";
import { paymentsService } from "./payments.service";
import { currentUserId, recordAudit, SessionUpdatableService } from "./session-service";
import { bookingsRepository, type BookingRow } from "./bookings.repository";

export type CreateBookingResult = BookingRow & { paymentPublicId: string | null; codeError: CodeError | null };

export type BookingRequest = {
  occurrencePublicId: string;
  startsAt: string;
  choice: BookingChoice;
  extensionSteps: number;
  childPublicIds: string[];
  adults: number;
  code?: string | null;
  useCoins?: boolean;
  methodId?: string;
};

const newBookingId = makePublicId("bkg");
const newPaymentId = makePublicId("pay");

function validateRequest(input: BookingRequest): Date {
  if (!Number.isInteger(input.adults) || input.adults < 0) throw new ValidationError("Adults is invalid.");
  if (!Number.isInteger(input.extensionSteps) || input.extensionSteps < 0) throw new ValidationError("Extension is invalid.");
  const ids = input.childPublicIds;
  if (!Array.isArray(ids) || ids.length === 0) throw new ValidationError("Pick at least one child.");
  if (new Set(ids).size !== ids.length) throw new ValidationError("A child can only be picked once.");
  const startsAt = new Date(input.startsAt);
  if (Number.isNaN(startsAt.getTime())) throw new ValidationError("Start time is invalid.");
  return startsAt;
}

class BookingsService extends SessionUpdatableService<typeof bookings> {
  /**
   * Everything a booking charges, from one code path. It only reads: saving re-checks what it
   * relied on (the class and day versions, the coupon's redemptions, the coin balance).
   */
  private async compute(userPublicId: string, input: BookingRequest) {
    const startsAt = validateRequest(input);
    const [user] = await db.select({ id: users.id }).from(users).where(eq(users.publicId, userPublicId)).limit(1);
    if (!user) throw new ValidationError("Sign in to book.");

    const rails = await paymentsService.enabledRails();
    const { currency } = await getAppClock();
    const cfg = await getPaymentConfig();
    const { maxDiscountPct } = await getDiscountSettings();
    const globalTable = await getDefaultPrices();
    const code = input.code?.trim() ? input.code : null;

    const [occurrence] = await db
      .select()
      .from(studioSessionOccurrences)
      .where(eq(studioSessionOccurrences.publicId, input.occurrencePublicId))
      .limit(1);
    if (!occurrence) throw new ValidationError("Session not found.");
    if (occurrence.status === "cancelled") throw new ValidationError("This session was cancelled.");

    const [session] = await db.select().from(studioSessions).where(eq(studioSessions.id, occurrence.sessionId)).limit(1);
    if (!session) throw new ValidationError("Session not found.");
    if (session.bookingType === "enquire_only") throw new ValidationError("This class is by enquiry only.");

    const kids = await db
      .select()
      .from(children)
      .where(and(eq(children.userId, user.id), inArray(children.publicId, input.childPublicIds)));
    if (kids.length !== input.childPublicIds.length) throw new ValidationError("Pick your own children.");
    const waivers = new Map<string, boolean>();
    for (const kid of kids) {
      const verdict = checkAge(session, ageOn(kid.dateOfBirth, occurrence.occursOn));
      if (verdict === "blocked") throw new ValidationError(`${kid.name} is outside the age range for this class.`);
      waivers.set(kid.id, verdict === "waiver");
    }

    const [existing] = await db
      .select({ id: bookings.id })
      .from(bookings)
      .where(
        and(
          eq(bookings.occurrenceId, occurrence.id),
          eq(bookings.userId, user.id),
          inArray(bookings.status, [...RESERVED_BOOKING_STATUSES]),
        ),
      )
      .limit(1);
    if (existing) throw new ValidationError("You've already booked this class on that day.");

    const price: Quote = quoteBooking({
      pricing: session.pricing,
      layers: [occurrence.prices, session.prices, globalTable],
      globalTable,
      occursOn: occurrence.occursOn,
      windowStart: occurrence.startsAt,
      windowEnd: occurrence.endsAt,
      startsAt,
      choice: input.choice,
      extensionSteps: input.extensionSteps,
      children: kids.length,
      adults: input.adults,
    });

    // Seats are checked against the chosen time; the day's version guards it when saving.
    const reserved = await db
      .select({ startsAt: bookings.startsAt, endsAt: bookings.endsAt, seats: bookings.seats })
      .from(bookings)
      .where(and(eq(bookings.occurrenceId, occurrence.id), inArray(bookings.status, [...RESERVED_BOOKING_STATUSES])));

    const now = new Date();
    assertCanBook({
      published: session.published,
      archived: session.archived,
      startsAt,
      now,
      remaining: remainingSeats(occurrence.capacity, seatsDuring(reserved, startsAt, price.endsAt)),
      seats: kids.length,
    });

    const pricedClass = price.subtotal > 0;
    // Never fall back to a free booking: a priced class needs a way to pay.
    if (pricedClass && rails.length === 0) throw new ValidationError("Online payment isn't set up yet. Message us to book this class.");
    const method = pricedClass
      ? findMethod(cfg, input.methodId ?? rails[0]!.id) ?? rails.find((r) => r.enabled) ?? rails[0]
      : undefined;
    if (pricedClass && !method?.enabled) throw new ValidationError("No payment method is enabled.");

    const rules = pricedClass
      ? await discountsService.loadPricing({ code, userId: user.id })
      : { discounts: [], coupon: null };
    // Coins: only with a coin rate set.
    const rate = input.useCoins && pricedClass ? await walletService.walletRate() : null;
    const balance = rate ? await walletService.balance(user.id) : 0;
    const coins = rate && balance > 0 ? { balance, rate } : null;

    // ponytail: discounts see the whole booking as one line; split per child when per-child discounts exist.
    const lines: BookingQuote | null = pricedClass
      ? priceBooking({
          unitPrice: price.subtotal,
          seats: 1,
          session: { id: session.id, category: session.category },
          method: method ?? null,
          discounts: rules.discounts,
          coupon: rules.coupon,
          codeTyped: Boolean(code),
          maxDiscountPct,
          now: now.getTime(),
          coins,
        })
      : null;
    return { user, occurrence, session, kids, waivers, startsAt, price, lines, method, currency };
  }

  async quote(input: BookingRequest, userPublicId: string): Promise<Quote & { total: number; lines: BookingQuote; currency: string }> {
    const c = await this.compute(userPublicId, input);
    const lines: BookingQuote = c.lines ?? { subtotal: c.price.subtotal, adjustments: [], discountTotal: 0, taxTotal: 0, total: 0, codeError: null };
    return { ...c.price, total: lines.total, lines, currency: c.currency };
  }

  async createForUser(userPublicId: string, input: BookingRequest): Promise<CreateBookingResult> {
    const actorId = await currentUserId();
    const { currency } = await getAppClock();

    const { booking, paymentPublicId, codeError } = await retryOnConflict(async () => {
      const { user, occurrence, session, kids, waivers, startsAt, price, lines: quote, method } = await this.compute(
        userPublicId,
        input,
      );
      const needsPay = quote != null && quote.total > 0;
      const bookingPublicId = newBookingId();

      // The day and its class must still be as read: that covers seats, prices, cancellation and
      // publishing. Taking the seat bumps the day's version, so only one of two racing bookings saves.
      const writes: Write[] = [
        guard(sql`exists (select 1 from ${studioSessionOccurrences} where ${and(eq(studioSessionOccurrences.id, occurrence.id), eq(studioSessionOccurrences.version, occurrence.version))})`),
        guard(sql`exists (select 1 from ${studioSessions} where ${and(eq(studioSessions.id, session.id), eq(studioSessions.version, session.version))})`),
        db
          .update(studioSessionOccurrences)
          .set({ version: occurrence.version + 1 })
          .where(eq(studioSessionOccurrences.id, occurrence.id)),
        db.insert(bookings).values({
          id: bookingPublicId,
          sessionId: session.id,
          occurrenceId: occurrence.id,
          userId: user.id,
          seats: kids.length,
          startsAt,
          endsAt: price.endsAt,
          optionKey: input.choice.kind === "option" ? input.choice.key : null,
          lengthMinutes: Math.round((price.endsAt.getTime() - startsAt.getTime()) / 60_000),
          extensionSteps: input.extensionSteps,
          adults: input.adults,
          status: needsPay ? "pending" : "confirmed",
          pricing: quote ? toPricing(quote) : null,
          createdBy: actorId,
          updatedBy: actorId,
        }),
        db.insert(bookingChildren).values(
          kids.map((kid) => ({
            bookingId: bookingPublicId,
            childId: kid.id,
            waiverUsed: waivers.get(kid.id) ?? false,
            createdBy: actorId,
            updatedBy: actorId,
          })),
        ),
      ];

      const applied = quote?.adjustments.find((a) => a.kind === "coupon");
      if (applied) {
        const [c] = await db
          .select({ id: coupons.id, redemptionCount: coupons.redemptionCount })
          .from(coupons)
          .where(eq(coupons.publicId, applied.publicId))
          .limit(1);
        if (!c) throw new ValidationError("Could not apply the code.");
        // Every redemption bumps the count, so an unchanged count keeps both caps true.
        writes.push(
          guard(sql`exists (select 1 from ${coupons} where ${and(eq(coupons.id, c.id), eq(coupons.redemptionCount, c.redemptionCount), eq(coupons.active, true))})`),
          db
            .update(coupons)
            .set({ redemptionCount: c.redemptionCount + 1, updatedBy: actorId })
            .where(eq(coupons.id, c.id)),
          db.insert(couponRedemptions).values({
            couponId: c.id,
            bookingId: bookingPublicId,
            userId: user.id,
            amountApplied: applied.amount.toFixed(2),
            createdBy: actorId,
            updatedBy: actorId,
          }),
        );
      }
      // Coins write their own discount ledger row through the wallet service.
      const wallet = quote?.adjustments.find((a) => a.kind === "wallet");
      if (wallet?.coins) {
        writes.push(
          ...(await spendBookingCoins({ userId: user.id, bookingId: bookingPublicId, coins: wallet.coins, amount: wallet.amount, hold: needsPay })),
        );
      }
      const priceCuts = quote?.adjustments.filter((a) => a.kind !== "wallet") ?? [];
      const cutTotal = priceCuts.reduce((sum, a) => sum + a.amount, 0);
      if (cutTotal > 0) {
        writes.push(
          ledgerService.record({
            userId: user.id,
            bookingId: bookingPublicId,
            direction: "credit",
            type: "discount",
            amount: cutTotal.toFixed(2),
            currency,
            memo: priceCuts.map((a) => a.name).join(", "),
          }),
        );
      }

      let paymentPublicId: string | null = null;
      if (needsPay && method) {
        const initiated = providerFor(method).initiate({ orderRef: bookingPublicId, amount: quote.total, method });
        const reference = initiated.kind === "manual_instructions" ? initiated.reference : bookingPublicId;
        paymentPublicId = newPaymentId();
        writes.push(
          db.insert(payments).values({
            id: paymentPublicId,
            bookingId: bookingPublicId,
            userId: user.id,
            status: "awaiting_payment",
            method: method.id,
            amount: quote.total.toFixed(2),
            currency,
            reference,
            createdBy: actorId,
            updatedBy: actorId,
          }),
        );
      }

      await atomic(writes);
      const [booking] = await db.select().from(bookings).where(eq(bookings.id, bookingPublicId)).limit(1);
      return { booking: booking!, paymentPublicId, codeError: quote?.codeError ?? null };
    });

    await recordAudit({
      entity: "bookings",
      entityPublicId: booking.publicId,
      operation: "create",
      changes: {
        occurrencePublicId: input.occurrencePublicId,
        seats: booking.seats,
        adults: input.adults,
        status: booking.status,
        paymentPublicId,
        adjustments: booking.pricing?.adjustments ?? [],
      },
      createdBy: actorId,
    });
    return { ...booking, paymentPublicId, codeError };
  }

  /**
   * Staff cancel: frees the seat and settles the family's coins (see
   * takeBackBookingCoins). An unpaid payment is rejected so it can't be claimed.
   * The batch saves only if the booking and its payment are still as read.
   */
  async cancel(bookingPublicId: string): Promise<void> {
    const actorId = await currentUserId();
    const booking = await retryOnConflict(async () => {
      const [row] = await db
        .select({ id: bookings.id, publicId: bookings.publicId, userId: bookings.userId, status: bookings.status, userPublicId: users.publicId })
        .from(bookings)
        .innerJoin(users, eq(users.id, bookings.userId))
        .where(eq(bookings.publicId, bookingPublicId))
        .limit(1);
      if (!row) throw new ValidationError("Booking not found.");
      if (row.status === "cancelled") throw new ValidationError("This booking is already cancelled.");
      const [pay] = await db.select().from(payments).where(eq(payments.bookingId, row.id)).limit(1);

      const paid = pay?.status === "paid";
      const writes: Write[] = [
        guard(sql`exists (select 1 from ${bookings} where ${and(eq(bookings.id, row.id), eq(bookings.status, row.status))})`),
        pay
          ? guard(sql`exists (select 1 from ${payments} where ${and(eq(payments.id, pay.id), eq(payments.status, pay.status))})`)
          : guard(sql`not exists (select 1 from ${payments} where ${eq(payments.bookingId, row.id)})`),
        ...(await takeBackBookingCoins({
          userId: row.userId,
          userPublicId: row.userPublicId,
          bookingId: row.id,
          bookingPublicId: row.publicId,
          paid,
        })),
      ];
      if (pay && !paid && pay.status !== "refunded") {
        writes.push(db.update(payments).set({ status: "rejected", note: "Booking cancelled", updatedBy: actorId }).where(eq(payments.id, pay.id)));
      }
      writes.push(db.update(bookings).set({ status: "cancelled", updatedBy: actorId }).where(eq(bookings.id, row.id)));
      await atomic(writes);
      return row;
    });
    await recordAudit({
      entity: "bookings",
      entityPublicId: booking.publicId,
      operation: "update",
      changes: { status: { from: booking.status, to: "cancelled" } },
      createdBy: actorId,
    });
  }

  async listForOccurrence(occurrencePublicId: string): Promise<
    { publicId: string; seats: number; status: BookingRow["status"]; family: string; children: string[]; paymentStatus: string | null }[]
  > {
    const rows = await db
      .select({
        id: bookings.id,
        publicId: bookings.publicId,
        seats: bookings.seats,
        status: bookings.status,
        name: users.name,
        email: users.email,
        paymentStatus: payments.status,
      })
      .from(bookings)
      .innerJoin(studioSessionOccurrences, eq(studioSessionOccurrences.id, bookings.occurrenceId))
      .innerJoin(users, eq(users.id, bookings.userId))
      .leftJoin(payments, eq(payments.bookingId, bookings.id))
      .where(eq(studioSessionOccurrences.publicId, occurrencePublicId))
      .orderBy(desc(bookings.createdAt));
    const kids = rows.length
      ? await db
          .select({ bookingId: bookingChildren.bookingId, name: children.name, waiver: bookingChildren.waiverUsed })
          .from(bookingChildren)
          .innerJoin(children, eq(children.id, bookingChildren.childId))
          .where(inList(bookingChildren.bookingId, rows.map((r) => r.id)))
      : [];
    return rows.map((r) => ({
      publicId: r.publicId,
      seats: r.seats,
      status: r.status,
      family: r.name ?? r.email ?? "Customer",
      children: kids.filter((k) => k.bookingId === r.id).map((k) => (k.waiver ? `${k.name} (age waiver)` : k.name)),
      paymentStatus: r.paymentStatus,
    }));
  }

  async listForUser(
    userPublicId: string,
  ): Promise<Array<BookingRow & { sessionTitle: string; paymentPublicId: string | null }>> {
    const [user] = await db.select({ id: users.id }).from(users).where(eq(users.publicId, userPublicId)).limit(1);
    if (!user) return [];
    const rows = await db
      .select({
        booking: bookings,
        sessionTitle: studioSessions.title,
        occursOn: studioSessionOccurrences.occursOn,
        paymentPublicId: payments.publicId,
      })
      .from(bookings)
      .innerJoin(studioSessions, eq(studioSessions.id, bookings.sessionId))
      .innerJoin(studioSessionOccurrences, eq(studioSessionOccurrences.id, bookings.occurrenceId))
      .leftJoin(payments, eq(payments.bookingId, bookings.id))
      .where(eq(bookings.userId, user.id))
      .orderBy(desc(studioSessionOccurrences.occursOn));
    return rows.map(({ booking, sessionTitle, paymentPublicId }) => ({ ...booking, sessionTitle, paymentPublicId }));
  }

  async listConfirmedOccurrencePublicIds(userPublicId: string): Promise<string[]> {
    const [user] = await db.select({ id: users.id }).from(users).where(eq(users.publicId, userPublicId)).limit(1);
    if (!user) return [];
    const rows = await db
      .select({ publicId: studioSessionOccurrences.publicId })
      .from(bookings)
      .innerJoin(studioSessionOccurrences, eq(studioSessionOccurrences.id, bookings.occurrenceId))
      .where(
        and(eq(bookings.userId, user.id), inArray(bookings.status, [...RESERVED_BOOKING_STATUSES])),
      );
    return rows.map((row) => row.publicId);
  }
}

export const bookingsService = new BookingsService(bookingsRepository);
