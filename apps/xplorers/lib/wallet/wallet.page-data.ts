import { desc, eq, sql } from "drizzle-orm";
import { parseFilterState } from "@foundry/design-system";
import { db } from "@/db/d1/client";
import { bookings, coinRate, eventPayout, users, walletLedger } from "@/db/d1/schema";
import { formatAppWhen } from "@/lib/app-clock";
import type { ListSearch } from "@/lib/list-search";
import { getAppClock, getMaxWalletBalance } from "@/lib/services/app-settings.service";
import { EVENT_LABELS, PAYOUT_EVENTS, walletService } from "@/lib/services/wallet.service";

const DESCRIPTIONS = {
  booking_paid: "Each booking, when staff verify its payment. Free bookings earn nothing.",
  first_booking: "Welcome bonus: once per customer, on their first paid booking.",
  birthday_booking: "A paid booking for a Birthday class.",
} as const satisfies Record<(typeof PAYOUT_EVENTS)[number], string>;

export async function walletPayoutsPageData() {
  await walletService.ensurePayoutRows();
  const rows = await db.select().from(eventPayout);
  const byEvent = new Map(rows.map((r) => [r.eventType, r]));
  return {
    rows: PAYOUT_EVENTS.map((event) => ({
      event,
      label: EVENT_LABELS[event],
      description: DESCRIPTIONS[event],
      enabled: byEvent.get(event)?.enabled ?? false,
      coins: byEvent.get(event)?.coins ?? 0,
    })),
  };
}

export async function walletCoinRatePageData() {
  const { currency } = await getAppClock();
  const [[latest], maxWalletBalance] = await Promise.all([
    db.select({ valuePerCoin: coinRate.valuePerCoin }).from(coinRate).where(eq(coinRate.currency, currency)).orderBy(desc(coinRate.createdAt)).limit(1),
    getMaxWalletBalance(),
  ]);
  return { currency, current: latest ?? null, maxWalletBalance };
}

export async function walletLedgerPageData(sp: ListSearch) {
  const { page } = parseFilterState([], sp);
  const [rows, [{ total }], { timezone }] = await Promise.all([
    db
      .select({
        publicId: walletLedger.publicId,
        createdAt: walletLedger.createdAt,
        direction: walletLedger.direction,
        eventType: walletLedger.eventType,
        sourceType: walletLedger.sourceType,
        coins: walletLedger.coins,
        memo: walletLedger.memo,
        name: users.name,
        email: users.email,
        bookingPublicId: bookings.publicId,
      })
      .from(walletLedger)
      .leftJoin(users, eq(users.id, walletLedger.userId))
      .leftJoin(bookings, eq(bookings.id, walletLedger.orderId))
      .orderBy(desc(walletLedger.createdAt), desc(walletLedger.id))
      .limit(page.size)
      .offset(page.page * page.size),
    db.select({ total: sql<number>`cast(count(*) as int)` }).from(walletLedger),
    getAppClock(),
  ]);
  return {
    page: page.page,
    size: page.size,
    total,
    rows: rows.map((r) => ({
      publicId: r.publicId,
      when: formatAppWhen(r.createdAt, timezone),
      direction: r.direction,
      eventLabel: r.eventType ? EVENT_LABELS[r.eventType] : null,
      sourceType: r.sourceType,
      coins: r.coins,
      memo: r.memo,
      who: r.name ?? r.email,
      orderLabel: r.bookingPublicId,
      orderHref: null,
    })),
  };
}
