import { ValidationError } from "@foundry/commons";
import { centsToAmount } from "@/db/d1/money";
import { createLogger } from "@foundry/commons/logger";
import {
  canClaim,
  canVerify,
  enabledMethods,
  findMethod,
  type PaymentMethodConfig,
} from "@foundry/payments";
import { PAYMENTS_PLUGIN_ID } from "@foundry/payments/plugin";
import { and, eq, sql, type SQL } from "drizzle-orm";
import type { Condition } from "@foundry/commons/model/condition";
import type { Page, PageRequest } from "@foundry/commons/util/pagination";
import { columnResolver, conditionToSql, pageOrder, UpdatableRepository } from "@foundry/database";
import type { SortState } from "@foundry/design-system/list-sort";
import { db, type Db } from "@/db/d1/client";
import { atomic, guard, retryOnConflict, type Write } from "@/db/d1/atomic";
import { bookings, payments, studioSessionOccurrences, users, type BookingPricing } from "@/db/d1/schema";
import { getIntegrationsConfig, getPaymentConfig } from "./app-settings.service";
import { ledgerService } from "./ledger.service";
import { settleBookingCoins, walletService } from "./wallet.service";
import { currentUserId, recordAudit, SessionUpdatableService } from "./session-service";

const log = createLogger("payments");

export type PaymentRow = typeof payments.$inferSelect;

export type PaymentListRow = {
  publicId: string;
  createdAt: number;
  status: PaymentRow["status"];
  method: string;
  amount: string;
  currency: string;
  reference: string | null;
  customerName: string | null;
  customerEmail: string | null;
  bookingPublicId: string;
};

export type PaymentSortColumn = "time" | "amount" | "status";
export type PaymentPageRow = PaymentListRow & { customerPublicId: string; occurrencePublicId: string };
export type PaymentStats = { paidTotal: string; pending: number; rejected: number; thisWeek: number };

const paymentColumns = columnResolver({
  status: payments.status,
  method: payments.method,
  createdAt: payments.createdAt,
  reference: payments.reference,
  name: users.name,
  email: users.email,
}, "sqlite");

class PaymentsService extends SessionUpdatableService<typeof payments> {
  protected sensitive = true;

  async paymentsInstalled(): Promise<boolean> {
    const cfg = await getIntegrationsConfig();
    const flag = cfg[PAYMENTS_PLUGIN_ID] as { installed?: boolean } | undefined;
    return Boolean(flag?.installed);
  }

  async enabledRails(): Promise<PaymentMethodConfig[]> {
    if (!(await this.paymentsInstalled())) return [];
    // Catalog is cash + e-Transfer only; ignore any leftover manual/card row.
    return enabledMethods(await getPaymentConfig()).filter(
      (m) => m.id === "cash" || m.id === "etransfer",
    );
  }

  async readForFamily(
    publicId: string,
    userPublicId: string,
  ): Promise<PaymentRow & { methodConfig: PaymentMethodConfig; bookingPublicId: string; pricing: BookingPricing | null }> {
    const row = await this.read(publicId);
    const [owner] = await db.select({ publicId: users.publicId }).from(users).where(eq(users.id, row.userId)).limit(1);
    if (!owner || owner.publicId !== userPublicId) throw new ValidationError("Payment not found.");
    const cfg = await getPaymentConfig();
    const methodConfig = findMethod(cfg, row.method);
    if (!methodConfig) throw new ValidationError("Payment method is no longer configured.");
    const [booking] = await db
      .select({ publicId: bookings.publicId, pricing: bookings.pricing })
      .from(bookings)
      .where(eq(bookings.id, row.bookingId))
      .limit(1);
    if (!booking) throw new ValidationError("Booking not found.");
    return { ...row, methodConfig, bookingPublicId: booking.publicId, pricing: booking.pricing };
  }

  /**
   * Changes a payment only while it is still in `from` (and `also` holds), so a slower request
   * cannot overwrite what a faster one decided.
   */
  private async move(publicId: string, from: PaymentRow["status"], patch: Partial<PaymentRow>, also: SQL = sql`1`): Promise<PaymentRow> {
    const actorId = await currentUserId();
    const [row] = await db
      .update(payments)
      .set({ ...patch, updatedBy: actorId, updatedAt: Date.now() })
      .where(and(eq(payments.publicId, publicId), eq(payments.status, from), also))
      .returning();
    if (!row) throw new ValidationError("This payment changed. Refresh and try again.");
    await recordAudit({
      entity: "payments",
      entityPublicId: publicId,
      operation: "update",
      changes: { status: { from, to: row.status } },
      createdBy: actorId,
    });
    return row;
  }

  async claim(publicId: string, userPublicId: string, reference: string): Promise<PaymentRow> {
    const row = await this.readForFamily(publicId, userPublicId);
    const [booking] = await db.select({ status: bookings.status }).from(bookings).where(eq(bookings.id, row.bookingId)).limit(1);
    if (booking?.status === "cancelled") throw new ValidationError("This booking was cancelled.");
    if (!canClaim(row.status)) throw new ValidationError("This payment cannot be claimed.");
    const trimmed = reference.trim();
    if (!trimmed) throw new ValidationError("Add the transfer reference.");
    return this.move(
      publicId,
      row.status,
      { status: "pending_verification", reference: trimmed, claimedAt: Date.now() },
      sql`not exists (select 1 from ${bookings} where ${and(eq(bookings.id, row.bookingId), eq(bookings.status, "cancelled"))})`,
    );
  }

  async verify(publicId: string): Promise<PaymentRow> {
    const row = await this.read(publicId);
    const [booking] = await db.select().from(bookings).where(eq(bookings.id, row.bookingId)).limit(1);
    if (!booking) throw new ValidationError("Booking not found.");
    const actorId = await currentUserId();

    const lapsed = await retryOnConflict(async () => {
      const [current] = await db.select({ status: payments.status }).from(payments).where(eq(payments.id, row.id)).limit(1);
      if (!current || !canVerify(current.status)) throw new ValidationError("This payment is not waiting on verification.");

      // Coins held at booking become spent. If the hold lapsed first, take the
      // coins again so they can't fund a second booking; never block the payment.
      const coins = await settleBookingCoins({ userId: row.userId, bookingId: booking.id, bookingPublicId: booking.publicId });
      const writes: Write[] = [
        // The status guard makes a second, concurrent verify stop here before coins or ledgers move.
        guard(sql`exists (select 1 from ${payments} where ${and(eq(payments.id, row.id), eq(payments.status, current.status))})`),
        db.update(payments).set({ status: "paid", capturedAt: Date.now(), updatedBy: actorId }).where(eq(payments.id, row.id)),
        ...coins.writes,
        db.update(bookings).set({ status: "confirmed" }).where(eq(bookings.id, booking.id)),
        ledgerService.record({
          userId: row.userId,
          bookingId: booking.id,
          paymentId: row.id,
          direction: "credit",
          type: "payment",
          amount: row.amount,
          currency: row.currency,
          memo: `booking ${booking.publicId}`,
          providerEventId: row.providerEventId,
        }),
      ];
      await atomic(writes);
      return coins.lapsed;
    });

    if (lapsed) {
      log.warn({ bookingPublicId: booking.publicId, ...lapsed }, "coin hold expired before payment verification");
      await recordAudit({
        entity: "bookings",
        entityPublicId: booking.publicId,
        operation: "update",
        changes: { coinHoldExpired: lapsed },
        createdBy: actorId,
      });
    }
    await walletService.awardBookingEvents(booking.id);
    return this.read(publicId);
  }

  async reject(publicId: string, note?: string): Promise<PaymentRow> {
    const row = await this.read(publicId);
    if (!canVerify(row.status)) throw new ValidationError("This payment is not waiting on verification.");
    return this.move(publicId, row.status, { status: "rejected", note: note?.trim() || null });
  }

  async listForOccurrence(
    occurrencePublicId: string,
  ): Promise<Array<PaymentRow & { bookingPublicId: string; seats: number; pricing: BookingPricing | null }>> {
    const rows = await db
      .select({
        payment: payments,
        bookingPublicId: bookings.publicId,
        seats: bookings.seats,
        pricing: bookings.pricing,
      })
      .from(payments)
      .innerJoin(bookings, eq(bookings.id, payments.bookingId))
      .innerJoin(studioSessionOccurrences, eq(studioSessionOccurrences.id, bookings.occurrenceId))
      .where(eq(studioSessionOccurrences.publicId, occurrencePublicId));
    return rows.map((r) => ({ ...r.payment, bookingPublicId: r.bookingPublicId, seats: r.seats, pricing: r.pricing }));
  }

  async listPage(
    condition: Condition | undefined,
    page: PageRequest,
    sort: SortState<PaymentSortColumn> = { column: "time", dir: "desc" },
  ): Promise<Page<PaymentPageRow>> {
    const where = conditionToSql(condition, paymentColumns);
    const SORT_COL = { time: payments.createdAt, amount: payments.amount, status: payments.status } as const;
    const [items, [{ count }]] = await Promise.all([
      db
        .select({
          publicId: payments.publicId,
          createdAt: payments.createdAt,
          status: payments.status,
          method: payments.method,
          amount: payments.amount,
          currency: payments.currency,
          reference: payments.reference,
          customerName: users.name,
          customerEmail: users.email,
          customerPublicId: users.publicId,
          bookingPublicId: bookings.publicId,
          occurrencePublicId: studioSessionOccurrences.publicId,
        })
        .from(payments)
        .innerJoin(users, eq(users.id, payments.userId))
        .innerJoin(bookings, eq(bookings.id, payments.bookingId))
        .innerJoin(studioSessionOccurrences, eq(studioSessionOccurrences.id, bookings.occurrenceId))
        .where(where)
        .orderBy(...pageOrder(sort.dir, SORT_COL[sort.column] ?? payments.createdAt, payments.id))
        .limit(page.size)
        .offset(page.page * page.size),
      db
        .select({ count: sql<number>`cast(count(*) as int)` })
        .from(payments)
        .innerJoin(users, eq(users.id, payments.userId))
        .where(where),
    ]);
    return { items, page: page.page, size: page.size, total: count };
  }

  async paymentStats(now = Date.now()): Promise<PaymentStats> {
    const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
    const [row] = await db
      .select({
        paidTotal: sql<number>`coalesce(sum(${payments.amount}) filter (where ${payments.status} = 'paid'), 0)`,
        pending: sql<number>`cast(count(*) filter (where ${payments.status} = 'pending_verification') as int)`,
        rejected: sql<number>`cast(count(*) filter (where ${payments.status} = 'rejected') as int)`,
        thisWeek: sql<number>`cast(count(*) filter (where ${payments.createdAt} >= ${weekAgo}) as int)`,
      })
      .from(payments);
    return { ...row!, paidTotal: centsToAmount(row!.paidTotal) };
  }

}

export const paymentsRepository = new UpdatableRepository<typeof payments, Db, string>(db, payments, payments.publicId, payments.id);
export const paymentsService = new PaymentsService(paymentsRepository);
