import { and, desc, eq, sql } from "drizzle-orm";
import type { Condition } from "@foundry/commons/model/condition";
import type { Page, PageRequest } from "@foundry/commons/util/pagination";
import { columnResolver, conditionToSql, pageOrder } from "@foundry/database";
import { db } from "@/db/d1/client";
import { centsToAmount } from "@/db/d1/money";
import { bookings, friendships, ledgerEntries, payments, studioSessionOccurrences, studioSessions, users } from "@/db/d1/schema";
import type { SortState } from "@foundry/design-system/list-sort";

export type CustomerSortColumn = "name" | "email" | "joined" | "bookings" | "spent" | "lastBooking";

export type CustomerRow = {
  publicId: string;
  name: string | null;
  username: string | null;
  email: string | null;
  phone: string | null;
  status: string;
  createdAt: number;
  bookingCount: number;
  totalSpent: string;
  lastBookingAt: number | null;
};

// Correlated, so the bookings join below cannot multiply the payment sum. `users.id`
// is spelled out: drizzle drops the table prefix on single-table selects, which
// would bind a bare "id" to the subquery's own table.
// Only verified money counts: pending and rejected payments are not spend.
const SPENT_SQL = sql<number>`(select coalesce(sum(p.amount), 0) from ${payments} p where p.user_id = users.id and p.status = 'paid')`;
const BOOKINGS_SQL = sql<number>`count(${bookings.id}) filter (where ${bookings.status} <> 'cancelled')`;
const LAST_BOOKING_SQL = sql<string | null>`max(${bookings.createdAt})`;

/** Customers = `users` with role `user` (families). Staff never appear. */
export async function listCustomersPage(
  condition: Condition | undefined,
  page: PageRequest,
  sort: SortState<CustomerSortColumn> = { column: "joined", dir: "desc" },
): Promise<Page<CustomerRow>> {
  const where = and(
    eq(users.role, "user"),
    conditionToSql(
      condition,
      columnResolver({
        name: users.name,
        username: users.username,
        email: users.email,
        phone: users.phone,
        status: users.status,
        createdAt: users.createdAt,
      }, "sqlite"),
    ),
  );

  const SORT_COL = {
    name: users.name,
    email: users.email,
    joined: users.createdAt,
    bookings: BOOKINGS_SQL,
    spent: SPENT_SQL,
    lastBooking: LAST_BOOKING_SQL,
  } as const;

  const [rows, [{ count }]] = await Promise.all([
    db
      .select({
        publicId: users.publicId,
        name: users.name,
        username: users.displayUsername,
        email: users.email,
        phone: users.phone,
        status: users.status,
        createdAt: users.createdAt,
        bookingCount: BOOKINGS_SQL.mapWith(Number),
        totalSpent: SPENT_SQL,
        lastBookingAt: LAST_BOOKING_SQL,
      })
      .from(users)
      .leftJoin(bookings, eq(bookings.userId, users.id))
      .where(where)
      .groupBy(users.id)
      .orderBy(...pageOrder(sort.dir, SORT_COL[sort.column] ?? users.createdAt, users.id))
      .limit(page.size)
      .offset(page.page * page.size),
    db.select({ count: sql<number>`cast(count(*) as int)` }).from(users).where(where),
  ]);

  const items = rows.map((r) => ({ ...r, totalSpent: centsToAmount(r.totalSpent), lastBookingAt: r.lastBookingAt == null ? null : Number(r.lastBookingAt) }));
  return { items, page: page.page, size: page.size, total: count };
}

export type CustomerStats = { total: number; active: number; withBookings: number; newThisWeek: number };

export async function customerStats(now = Date.now()): Promise<CustomerStats> {
  const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
  const [row] = await db
    .select({
      total: sql<number>`cast(count(*) as int)`,
      active: sql<number>`cast(count(*) filter (where ${users.status} = 'active') as int)`,
      withBookings: sql<number>`cast(count(*) filter (where exists (select 1 from ${bookings} b where b.user_id = users.id and b.status <> 'cancelled')) as int)`,
      newThisWeek: sql<number>`cast(count(*) filter (where ${users.createdAt} >= ${weekAgo}) as int)`,
    })
    .from(users)
    .where(eq(users.role, "user"));
  return row!;
}

export type Customer360 = {
  profile: {
    publicId: string;
    name: string | null;
    username: string | null;
    email: string | null;
    phone: string | null;
    status: string;
    createdAt: number;
    friendCount: number;
  };
  bookings: {
    publicId: string;
    classTitle: string;
    occurrencePublicId: string;
    occursOn: string;
    seats: number;
    status: string;
    total: number | null;
    createdAt: number;
  }[];
  payments: {
    publicId: string;
    createdAt: number;
    status: string;
    method: string;
    reference: string | null;
    amount: string;
    currency: string;
    bookingPublicId: string;
  }[];
  ledger: {
    publicId: string;
    createdAt: number;
    direction: string;
    type: string;
    amount: string;
    currency: string;
    memo: string | null;
  }[];
};

// ponytail: 200 rows per section; page these if a family ever books that much.
const SECTION_LIMIT = 200;

/** Everything staff need on one family's page. Null for unknown ids and for staff.
 * A section the caller may not see is not queried (it comes back empty). */
export async function getCustomer360(
  publicId: string,
  include: { bookings: boolean; payments: boolean; ledger: boolean } = { bookings: true, payments: true, ledger: true },
): Promise<Customer360 | null> {
  const [profile] = await db
    .select({
      id: users.id,
      publicId: users.publicId,
      name: users.name,
      username: users.displayUsername,
      email: users.email,
      phone: users.phone,
      status: users.status,
      createdAt: users.createdAt,
      // Spelled-out users.id: see SPENT_SQL.
      friendCount: sql<number>`(select cast(count(*) as int) from ${friendships} fr where fr.status = 'accepted' and (fr.requester_id = users.id or fr.addressee_id = users.id))`,
    })
    .from(users)
    .where(and(eq(users.publicId, publicId), eq(users.role, "user")))
    .limit(1);
  if (!profile) return null;

  const [bookingRows, paymentRows, ledgerRows] = await Promise.all([
    !include.bookings ? [] : db
      .select({
        publicId: bookings.publicId,
        classTitle: studioSessions.title,
        occurrencePublicId: studioSessionOccurrences.publicId,
        occursOn: studioSessionOccurrences.occursOn,
        seats: bookings.seats,
        status: bookings.status,
        pricing: bookings.pricing,
        createdAt: bookings.createdAt,
      })
      .from(bookings)
      .innerJoin(studioSessionOccurrences, eq(studioSessionOccurrences.id, bookings.occurrenceId))
      .innerJoin(studioSessions, eq(studioSessions.id, bookings.sessionId))
      .where(eq(bookings.userId, profile.id))
      .orderBy(desc(studioSessionOccurrences.occursOn), desc(bookings.id))
      .limit(SECTION_LIMIT),
    !include.payments ? [] : db
      .select({
        publicId: payments.publicId,
        createdAt: payments.createdAt,
        status: payments.status,
        method: payments.method,
        reference: payments.reference,
        amount: payments.amount,
        currency: payments.currency,
        bookingPublicId: bookings.publicId,
      })
      .from(payments)
      .innerJoin(bookings, eq(bookings.id, payments.bookingId))
      .where(eq(payments.userId, profile.id))
      .orderBy(desc(payments.createdAt), desc(payments.id))
      .limit(SECTION_LIMIT),
    !include.ledger ? [] : db
      .select({
        publicId: ledgerEntries.publicId,
        createdAt: ledgerEntries.createdAt,
        direction: ledgerEntries.direction,
        type: ledgerEntries.type,
        amount: ledgerEntries.amount,
        currency: ledgerEntries.currency,
        memo: ledgerEntries.memo,
      })
      .from(ledgerEntries)
      .where(eq(ledgerEntries.userId, profile.id))
      .orderBy(desc(ledgerEntries.createdAt), desc(ledgerEntries.id))
      .limit(SECTION_LIMIT),
  ]);

  const { id: _id, ...rest } = profile;
  return {
    profile: rest,
    bookings: bookingRows.map(({ pricing, ...b }) => ({ ...b, total: pricing?.total ?? null })),
    payments: paymentRows,
    ledger: ledgerRows,
  };
}
