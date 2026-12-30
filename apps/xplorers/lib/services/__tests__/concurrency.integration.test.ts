import { afterEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { DrizzleD1Database } from "drizzle-orm/d1";
import { bookReq, flatPrice, PRICED_PRICING, pricedWindow } from "./test-fixtures";

// D1 has no row locks: each test lands a competing write after a service has read and before it writes.
const cash = { id: "cash", kind: "manual" as const, enabled: true, label: "Cash", taxes: [] };

vi.mock("@/lib/services/app-settings.service", async (orig) => ({
  ...(await orig<typeof import("@/lib/services/app-settings.service")>()),
  getPaymentConfig: async () => ({ methods: [cash] }),
  getAppClock: async () => ({ timezone: "America/Toronto", currency: "CAD" }),
  getDiscountSettings: async () => ({ maxDiscountPct: 100 }),
  getMaxWalletBalance: async () => null,
}));
vi.mock("@/lib/services/payments.service", async (orig) => {
  const mod = await orig<typeof import("@/lib/services/payments.service")>();
  mod.paymentsService.enabledRails = async () => [cash];
  return mod;
});

const { db } = await import("@/db/d1/client");
const schema = await import("@/db/d1/schema");
const { bookingsService } = await import("../bookings.service");
const { paymentsService } = await import("../payments.service");
const { walletService } = await import("../wallet.service");

afterEach(() => vi.restoreAllMocks());

/** Runs `competing` just before the next batch is sent. */
function beforeNextBatch(competing: () => Promise<unknown>) {
  const real = DrizzleD1Database.prototype.batch;
  const spy = vi.spyOn(DrizzleD1Database.prototype, "batch").mockImplementationOnce(async function (this: DrizzleD1Database, writes) {
    spy.mockRestore();
    await competing();
    return real.call(this, writes) as never;
  });
}

let n = 0;
async function family() {
  const tag = `race-${++n}`;
  const [user] = await db
    .insert(schema.users)
    .values({ name: tag, email: `${tag}@x.test` })
    .returning({ id: schema.users.id, publicId: schema.users.publicId });
  const [child] = await db
    .insert(schema.children)
    .values({ userId: user!.id, name: "Kid", dateOfBirth: "2018-01-01" })
    .returning({ publicId: schema.children.publicId });
  return { userId: user!.id, publicId: user!.publicId, childId: child!.publicId };
}

async function occurrence(capacity = 10, days = 7) {
  const startsAt = new Date(Date.now() + days * 86_400_000);
  const [s] = await db
    .insert(schema.studioSessions)
    .values({ title: "Race class", category: "kids", capacity, pricing: PRICED_PRICING, prices: flatPrice("25.00"), published: true })
    .returning({ id: schema.studioSessions.id });
  const [occ] = await db
    .insert(schema.studioSessionOccurrences)
    .values({ sessionId: s!.id, occursOn: startsAt.toISOString().slice(0, 10), ...pricedWindow(startsAt, capacity) })
    .returning({ id: schema.studioSessionOccurrences.id, publicId: schema.studioSessionOccurrences.publicId });
  return { id: occ!.id, publicId: occ!.publicId, startsAt };
}

const paymentOf = async (bookingId: string) =>
  (await db.select().from(schema.payments).where(eq(schema.payments.bookingId, bookingId)))[0]!;
const bookingOf = async (id: string) => (await db.select().from(schema.bookings).where(eq(schema.bookings.id, id)))[0]!;

describe("a write that lands between a service's read and its batch", () => {
  it("does not oversell the last seat", async () => {
    const [a, b] = [await family(), await family()];
    const occ = await occurrence(1);
    beforeNextBatch(() => bookingsService.createForUser(b.publicId, bookReq(occ, [b.childId])));
    await expect(bookingsService.createForUser(a.publicId, bookReq(occ, [a.childId]))).rejects.toThrow(/full|seat|space|left/i);
    const rows = await db.select().from(schema.bookings).where(eq(schema.bookings.occurrenceId, occ.id));
    expect(rows.map((r) => r.userId)).toEqual([b.userId]);
  });

  it("does not spend the same coins twice", async () => {
    await db.insert(schema.coinRate).values({ currency: "CAD", valuePerCoin: "0.1000" });
    const f = await family();
    await walletService.adjust({ userId: f.userId, coins: 100, memo: "test", actorId: null });
    const [one, two] = [await occurrence(10, 7), await occurrence(10, 8)];
    beforeNextBatch(() => bookingsService.createForUser(f.publicId, bookReq(two, [f.childId], { useCoins: true })));
    const booked = await bookingsService.createForUser(f.publicId, bookReq(one, [f.childId], { useCoins: true }));
    expect((await paymentOf(booked.id)).amount).toBe("25.00");
    const debits = await db
      .select()
      .from(schema.walletLedger)
      .where(and(eq(schema.walletLedger.userId, f.userId), eq(schema.walletLedger.direction, "debit")));
    expect(debits.reduce((sum, r) => sum + r.coins, 0)).toBe(100);
    expect(await walletService.balance(f.userId)).toBe(0);
  });

  it("does not verify a payment rejected meanwhile", async () => {
    const f = await family();
    const booked = await bookingsService.createForUser(f.publicId, bookReq(await occurrence(), [f.childId]));
    const pay = await paymentOf(booked.id);
    await paymentsService.claim(pay.publicId, f.publicId, "ref");
    beforeNextBatch(() => paymentsService.reject(pay.publicId));
    await expect(paymentsService.verify(pay.publicId)).rejects.toThrow();
    expect((await paymentOf(booked.id)).status).toBe("rejected");
    expect((await bookingOf(booked.id)).status).not.toBe("confirmed");
    expect(await db.select().from(schema.ledgerEntries).where(eq(schema.ledgerEntries.userId, f.userId))).toEqual(
      expect.not.arrayContaining([expect.objectContaining({ direction: "credit", type: "payment" })]),
    );
  });

  it("cancels cleanly when the payment is verified meanwhile", async () => {
    const f = await family();
    const booked = await bookingsService.createForUser(f.publicId, bookReq(await occurrence(), [f.childId]));
    const pay = await paymentOf(booked.id);
    await paymentsService.claim(pay.publicId, f.publicId, "ref");
    beforeNextBatch(() => paymentsService.verify(pay.publicId));
    await bookingsService.cancel(booked.publicId);
    expect((await bookingOf(booked.id)).status).toBe("cancelled");
    // The verified money is still on record as paid; cancelling must not turn it into a rejected attempt.
    expect((await paymentOf(booked.id)).status).toBe("paid");
  });
});
