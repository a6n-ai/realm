import { formatMoney, ValidationError } from "@foundry/commons";
import { createLogger } from "@foundry/commons/logger";
import { and, desc, eq, gt, ne, sql, type SQL } from "drizzle-orm";
import { db } from "@/db/d1/client";
import { atomic, guard, isGuardFailure, retryOnConflict, type Write } from "@/db/d1/atomic";
import {
  bookings,
  coinRate,
  eventPayout,
  ledgerEntries,
  payments,
  studioSessions,
  users,
  walletLedger,
  type AppEvent,
} from "@/db/d1/schema";
import { getAppClock, getMaxWalletBalance } from "./app-settings.service";

const log = createLogger("wallet");

/** How long coins stay held for a booking whose payment is still pending. */
export const COIN_HOLD_TTL_MS = 14 * 24 * 60 * 60 * 1000;

/** Events staff can attach coins to (manual_adjustment is staff grants; notify-only events are not payouts). */
export const PAYOUT_EVENTS = ["booking_paid", "first_booking", "birthday_booking"] as const satisfies readonly AppEvent[];

const signed = sql<number>`coalesce(sum(case when ${walletLedger.direction} = 'credit' then ${walletLedger.coins} else -${walletLedger.coins} end), 0)`;

/** Live holds count against the balance; lapsed ones do not. */
const spendable = (userId: string, now: number) =>
  and(eq(walletLedger.userId, userId), sql`(${walletLedger.reservedUntil} is null or ${walletLedger.reservedUntil} > ${now})`)!;

const balanceSql = (userId: string, now: number): SQL => sql`(select ${signed} from ${walletLedger} where ${spendable(userId, now)})`;

/** Guard: the family still has at least `coins` to spend. */
export const coinsAtLeast = (userId: string, coins: number, now: number): Write => guard(sql`${balanceSql(userId, now)} >= ${coins}`);

/** True when no wallet row matches. */
const none = (where: SQL) => sql`not exists (select 1 from ${walletLedger} where ${where})`;

const rowFor = (sourceType: string, sourceId: string, eventType?: string) =>
  and(
    eq(walletLedger.sourceType, sourceType),
    eq(walletLedger.sourceId, sourceId),
    eventType ? eq(walletLedger.eventType, eventType as AppEvent) : undefined,
  )!;

async function balance(userId: string, now = Date.now()): Promise<number> {
  const [row] = await db.select({ n: signed }).from(walletLedger).where(spendable(userId, now));
  return row?.n ?? 0;
}

/** One row per payout event so the admin grid always lists them; new rows start off. */
async function ensurePayoutRows(): Promise<void> {
  await db
    .insert(eventPayout)
    .values(PAYOUT_EVENTS.map((eventType) => ({ eventType, enabled: false, coins: 0 })))
    .onConflictDoNothing({ target: eventPayout.eventType });
}

/** Pays the configured coins for an event, once per (source, event). Over the wallet cap pays nothing. */
async function award(
  userId: string,
  eventType: AppEvent,
  source: { type: string; id: string },
  stillEarned: SQL = sql`1`,
): Promise<boolean> {
  const [cfg] = await db.select().from(eventPayout).where(eq(eventPayout.eventType, eventType)).limit(1);
  if (!cfg?.enabled || cfg.coins <= 0) return false;
  const cap = await getMaxWalletBalance();
  const writes: Write[] = [guard(stillEarned)];
  if (cap !== null) writes.push(guard(sql`${balanceSql(userId, Date.now())} + ${cfg.coins} <= ${cap}`));
  const insert = db
    .insert(walletLedger)
    .values({ userId, direction: "credit", eventType, sourceType: source.type, sourceId: source.id, coins: cfg.coins })
    .onConflictDoNothing({ target: [walletLedger.sourceType, walletLedger.sourceId, walletLedger.eventType] })
    .returning({ id: walletLedger.id });
  try {
    const results = await db.batch([...writes, insert] as unknown as [Write, ...Write[]]);
    return (results.at(-1) as unknown[]).length > 0;
  } catch (err) {
    // A guard failed: the booking was cancelled meanwhile, or the wallet is full.
    if (isGuardFailure(err)) return false;
    throw err;
  }
}

/**
 * Coins for a booking whose payment was just verified — only bookings where
 * money actually changed hands earn coins (a $0 booking paid by coupon or
 * coins earns nothing). The first-booking (welcome) bonus is keyed per
 * family, so it pays once, on the family's first paid booking.
 * Each award is once-only per booking through the ledger's earn index, so a
 * retry or a second caller pays nothing extra. Never throws into the caller.
 */
async function awardBookingEvents(bookingId: string): Promise<void> {
  try {
    const [row] = await db
      .select({
        publicId: bookings.publicId,
        userId: bookings.userId,
        userPublicId: users.publicId,
        category: studioSessions.category,
      })
      .from(bookings)
      .innerJoin(studioSessions, eq(studioSessions.id, bookings.sessionId))
      .innerJoin(users, eq(users.id, bookings.userId))
      .where(eq(bookings.id, bookingId))
      .limit(1);
    if (!row) return;
    const source = { type: "booking", id: row.publicId };
    // Re-checked in the award's own batch, so a cancel in between cannot leave coins behind.
    const confirmed = sql`exists (select 1 from ${bookings} where ${and(eq(bookings.id, bookingId), eq(bookings.status, "confirmed"))})`;
    await award(row.userId, "booking_paid", source, confirmed);
    // Keyed per family, so the earn index pays it exactly once even when two
    // bookings are verified at the same moment.
    await award(row.userId, "first_booking", { type: "user", id: row.userPublicId }, confirmed);
    if (row.category === "birthday") await award(row.userId, "birthday_booking", source, confirmed);
  } catch (err) {
    log.error({ err, bookingId }, "booking coin award failed");
  }
}

/** Staff give (+) or take (−) coins. The balance bounds are checked in the same batch as the write. */
async function adjust(input: { userId: string; coins: number; memo: string; actorId: string | null }): Promise<{ balance: number }> {
  const { userId, coins, actorId } = input;
  const memo = input.memo.trim();
  if (!Number.isInteger(coins) || coins === 0) throw new ValidationError("Coins must be a whole number other than 0.");
  if (!memo) throw new ValidationError("Add a reason.");
  const cap = await getMaxWalletBalance();
  return retryOnConflict(async () => {
    const now = Date.now();
    const next = (await balance(userId, now)) + coins;
    if (next < 0) throw new ValidationError("That would take the balance below zero.");
    if (coins > 0 && cap !== null && next > cap) throw new ValidationError("That would go over the wallet cap.");
    const bounds = [coinsAtLeast(userId, -coins, now)];
    if (coins > 0 && cap !== null) bounds.push(guard(sql`${balanceSql(userId, now)} + ${coins} <= ${cap}`));
    await atomic([
      ...bounds,
      db.insert(walletLedger).values({
        userId,
        direction: coins > 0 ? "credit" : "debit",
        eventType: "manual_adjustment",
        // A fresh source id per grant, so the earn-idempotency index never blocks a second one.
        sourceType: "adjustment",
        sourceId: `${userId}:${now}:${Math.random().toString(36).slice(2, 10)}`,
        coins: Math.abs(coins),
        memo,
        createdBy: actorId,
      }),
    ]);
    return { balance: await balance(userId) };
  });
}

/** Current coin value in the app currency, or null when no rate is set (wallet off). */
async function walletRate(): Promise<number | null> {
  const { currency } = await getAppClock();
  const [row] = await db
    .select({ v: coinRate.valuePerCoin })
    .from(coinRate)
    .where(eq(coinRate.currency, currency))
    .orderBy(desc(coinRate.createdAt))
    .limit(1);
  return row ? Number(row.v) : null;
}

async function recentTransactions(userId: string, limit: number) {
  return db
    .select()
    .from(walletLedger)
    .where(spendable(userId, Date.now()))
    .orderBy(desc(walletLedger.createdAt))
    .limit(limit);
}

async function heldCoins(userId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`coalesce(sum(${walletLedger.coins}), 0)` })
    .from(walletLedger)
    .where(and(eq(walletLedger.userId, userId), gt(walletLedger.reservedUntil, Date.now())));
  return row?.n ?? 0;
}

/** Internal id of a family (role user). Staff wallets are not adjustable from the console. */
async function familyUserId(publicId: string): Promise<string> {
  const [row] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.publicId, publicId), eq(users.role, "user")))
    .limit(1);
  if (!row) throw new ValidationError("Customer not found.");
  return row.id;
}

/** Plain names for app events (wallet + notifications). */
export const EVENT_LABELS: Record<AppEvent, string> = {
  booking_paid: "Booking paid",
  first_booking: "Welcome bonus (first booking)",
  birthday_booking: "Birthday booking",
  manual_adjustment: "From the team",
  wallet_credited: "Coins credited",
  ticket_created: "Support ticket opened",
  ticket_reply: "Support reply",
  ticket_resolved: "Ticket resolved",
  friend_request: "Friend request",
  friend_accepted: "Friend accepted",
  staff_invitation: "Staff invitation",
};

export type FamilyWallet = {
  balance: number;
  /** Coins set aside for bookings still waiting on payment. */
  held: number;
  value: string;
  recent: { publicId: string; when: number; coins: number; credit: boolean; label: string }[];
};

/** Balance (+ money value, + recent lines when asked) for a family, or null when the wallet is off. */
async function coinsForFamily(userPublicId: string, recent = 0): Promise<FamilyWallet | null> {
  const rate = await walletRate();
  if (rate === null) return null;
  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.publicId, userPublicId)).limit(1);
  if (!user) return null;
  const [coins, held, { currency }, rows] = await Promise.all([
    balance(user.id),
    heldCoins(user.id),
    getAppClock(),
    recent > 0 ? recentTransactions(user.id, recent) : Promise.resolve([]),
  ]);
  return {
    balance: coins,
    held,
    value: formatMoney(coins * rate, currency),
    recent: rows.map((r) => ({
      publicId: r.publicId,
      when: r.createdAt,
      coins: r.coins,
      credit: r.direction === "credit",
      label: r.memo ?? (r.eventType ? EVENT_LABELS[r.eventType as AppEvent] : r.sourceType === "redemption" ? "Used on a booking" : "Wallet"),
    })),
  };
}

export const walletService = {
  balance,
  award,
  adjust,
  recentTransactions,
  ensurePayoutRows,
  awardBookingEvents,
  walletRate,
  coinsForFamily,
  familyUserId,
};

/**
 * Writes for coins spent on a booking: held while payment is pending, spent now when nothing is due.
 * One redemption per booking, and never more than the family holds.
 */
export async function spendBookingCoins(args: {
  userId: string;
  bookingId: string;
  coins: number;
  amount: number;
  hold: boolean;
}): Promise<Write[]> {
  const { currency } = await getAppClock();
  const now = Date.now();
  return [
    guard(none(rowFor("redemption", args.bookingId))),
    coinsAtLeast(args.userId, args.coins, now),
    db.insert(walletLedger).values({
      userId: args.userId,
      direction: "debit",
      sourceType: "redemption",
      sourceId: args.bookingId,
      orderId: args.bookingId,
      coins: args.coins,
      memo: "Wallet coins",
      reservedUntil: args.hold ? now + COIN_HOLD_TTL_MS : null,
    }),
    db.insert(ledgerEntries).values({
      userId: args.userId,
      bookingId: args.bookingId,
      direction: "credit",
      type: "discount",
      amount: args.amount.toFixed(2),
      currency,
      memo: "coin redemption",
    }),
  ];
}

const redemptionOf = async (userId: string, bookingId: string) => {
  const [row] = await db
    .select({ id: walletLedger.id, coins: walletLedger.coins, reservedUntil: walletLedger.reservedUntil })
    .from(walletLedger)
    .where(and(eq(walletLedger.userId, userId), rowFor("redemption", bookingId)))
    .limit(1);
  return row;
};

/**
 * A booking's coin hold at payment time. Live: becomes a spend. Lapsed: the coins went back to the
 * wallet while the booking kept the coin-reduced price, so take them again (as many as the family still
 * has), or lapsing a hold could spend the same coins twice; the rest is reported for staff.
 */
export async function settleBookingCoins(args: {
  userId: string;
  bookingId: string;
  bookingPublicId: string;
}): Promise<{ writes: Write[]; lapsed: { coins: number; collected: number; notCollected: number } | null }> {
  const row = await redemptionOf(args.userId, args.bookingId);
  if (!row || row.reservedUntil == null) return { writes: [], lapsed: null };
  const now = Date.now();
  if (row.reservedUntil > now) {
    return {
      writes: [
        guard(sql`exists (select 1 from ${walletLedger} where ${and(eq(walletLedger.id, row.id), gt(walletLedger.reservedUntil, now))})`),
        db.update(walletLedger).set({ reservedUntil: null }).where(eq(walletLedger.id, row.id)),
      ],
      lapsed: null,
    };
  }
  const collected = Math.max(0, Math.min(await balance(args.userId, now), row.coins));
  const writes: Write[] = [guard(none(rowFor("redemption_late", args.bookingPublicId)))];
  if (collected > 0) {
    writes.push(
      coinsAtLeast(args.userId, collected, now),
      db.insert(walletLedger).values({
        userId: args.userId,
        direction: "debit",
        sourceType: "redemption_late",
        sourceId: args.bookingPublicId,
        orderId: args.bookingId,
        coins: collected,
        memo: "Wallet coins (hold lapsed before payment)",
      }),
    );
  }
  return { writes, lapsed: { coins: row.coins, collected, notCollected: row.coins - collected } };
}

/** Writes that undo an award, or none when it was never made or is already undone. */
async function reverseAward(userId: string, eventType: AppEvent, source: { type: string; id: string }): Promise<Write[]> {
  const [credit] = await db
    .select({ coins: walletLedger.coins })
    .from(walletLedger)
    .where(and(eq(walletLedger.userId, userId), rowFor(source.type, source.id, eventType)))
    .limit(1);
  if (!credit) return [];
  const reversal = `${source.type}_reversal`;
  const [done] = await db
    .select({ id: walletLedger.id })
    .from(walletLedger)
    .where(and(eq(walletLedger.userId, userId), rowFor(reversal, source.id, eventType)))
    .limit(1);
  if (done) return [];
  return [
    db
      .insert(walletLedger)
      .values({
        userId,
        direction: "debit",
        sourceType: reversal,
        sourceId: source.id,
        eventType,
        coins: credit.coins,
        memo: `reverses award (${eventType}) for ${source.type} ${source.id}`,
      })
      .onConflictDoNothing(),
  ];
}

/** Writes that hand back an unpaid booking's coins: a live hold ends, a spend (or a late re-collection) is credited. */
async function reverseRedemption(userId: string, bookingId: string): Promise<Write[]> {
  const debit = await redemptionOf(userId, bookingId);
  if (!debit) return [];
  let spent = debit.coins;
  if (debit.reservedUntil != null) {
    const now = Date.now();
    if (debit.reservedUntil > now) return [db.update(walletLedger).set({ reservedUntil: now }).where(eq(walletLedger.id, debit.id))];
    const [late] = await db
      .select({ coins: sql<number>`coalesce(sum(${walletLedger.coins}), 0)` })
      .from(walletLedger)
      .where(and(eq(walletLedger.userId, userId), eq(walletLedger.sourceType, "redemption_late"), eq(walletLedger.orderId, bookingId)));
    spent = late?.coins ?? 0;
    if (!spent) return [];
  }
  const [done] = await db.select({ id: walletLedger.id }).from(walletLedger).where(rowFor("redemption_reversal", bookingId)).limit(1);
  if (done) return [];
  return [
    guard(none(rowFor("redemption_reversal", bookingId))),
    db.insert(walletLedger).values({
      userId,
      direction: "credit",
      sourceType: "redemption_reversal",
      sourceId: bookingId,
      orderId: bookingId,
      coins: spent,
      memo: `reverses redemption for order ${bookingId}`,
    }),
  ];
}

/**
 * Coins for a booking being cancelled. Coins it earned come back off the wallet
 * (the welcome bonus only if no other paid booking remains). If it was never
 * paid, coins held for it go straight back; a paid booking's spent coins stay
 * spent, since giving money back is a separate step.
 */
export async function takeBackBookingCoins(args: {
  userId: string;
  userPublicId: string;
  bookingId: string;
  bookingPublicId: string;
  paid: boolean;
}): Promise<Write[]> {
  const booking = { type: "booking", id: args.bookingPublicId };
  const writes = [
    ...(await reverseAward(args.userId, "booking_paid", booking)),
    ...(await reverseAward(args.userId, "birthday_booking", booking)),
  ];
  const otherPaid = and(eq(payments.userId, args.userId), eq(payments.status, "paid"), ne(payments.bookingId, args.bookingId));
  const [other] = await db.select({ id: payments.id }).from(payments).where(otherPaid).limit(1);
  if (!other) {
    const welcome = await reverseAward(args.userId, "first_booking", { type: "user", id: args.userPublicId });
    if (welcome.length) writes.push(guard(sql`not exists (select 1 from ${payments} where ${otherPaid})`), ...welcome);
  }
  if (!args.paid) writes.push(...(await reverseRedemption(args.userId, args.bookingId)));
  return writes;
}
