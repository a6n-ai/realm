import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import * as s from "@/db/d1/schema";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import { NOTE_AMOUNT_MISMATCH } from "@/lib/payments/stripe-notes";
import { countStripeAttention, getLedgerKpis, getLogKpis, getPaymentKpis, listPayments, OVERDUE_DAYS } from "../payments-list.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

let seq = 0;
const uid = (p: string) => `${p}_${Date.now().toString(36)}_${(seq += 1)}`;
const DAY = 86_400_000;
const TZ = "America/Toronto";
// Fixed midday UTC inside Dec 2026 so `currentMonthEpochRange` is Dec 2026.
const NOW = Date.UTC(2026, 11, 15, 17, 0, 0);

const mkStaff = async (orgId: string) => {
  const [u] = await h.db.insert(s.users).values({ email: `${uid("stf")}@example.com`, name: "Staff", role: "admin", bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never).returning();
  await h.db.insert(s.member).values({ organizationId: orgId, userId: u!.id, role: "admin" } as never);
  return u!;
};

describe("getPaymentKpis", () => {
  it("computes dollar totals, counts, expired/overdue, and scopes by visible orgs", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    const a2 = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({ organizationId: a.org.id }).where(eq(s.orders.id, a2.order.id));

    const prevTs = Date.UTC(2026, 10, 15, 17, 0, 0); // Nov 2026
    await h.db.insert(s.payments).values([
      // Paid in current month on order a (two payments on one order -> ordersPaid = 1 for a)
      { orderId: a.order.id, organizationId: a.org.id, status: "paid", method: "etransfer", amount: "25.50", createdAt: NOW - DAY },
      { orderId: a.order.id, organizationId: a.org.id, status: "paid", method: "stripe", amount: "10.25", createdAt: NOW - 2 * DAY },
      // Paid in previous month
      { orderId: a2.order.id, organizationId: a.org.id, status: "paid", method: "etransfer", amount: "50.00", createdAt: prevTs },
      // Pending verification (uses claimedAt when set, else createdAt)
      { orderId: a2.order.id, organizationId: a.org.id, status: "pending_verification", method: "etransfer", amount: "30.00", createdAt: NOW - 3 * DAY, claimedAt: NOW - 2 * DAY },
      { orderId: a2.order.id, organizationId: a.org.id, status: "pending_verification", method: "etransfer", amount: "15.00", createdAt: NOW - DAY },
      // Awaiting payment: one overdue (>3d) and expired, one fresh and not expired, one void expiry (0)
      { orderId: a2.order.id, organizationId: a.org.id, status: "awaiting_payment", method: "stripe", amount: "40.00", createdAt: NOW - (OVERDUE_DAYS + 1) * DAY, expiresAt: NOW - 1000 },
      { orderId: a2.order.id, organizationId: a.org.id, status: "awaiting_payment", method: "stripe", amount: "20.00", createdAt: NOW - DAY, expiresAt: NOW + DAY },
      { orderId: a2.order.id, organizationId: a.org.id, status: "awaiting_payment", method: "stripe", amount: "5.00", createdAt: NOW - DAY, expiresAt: 0 },
      // Rejected
      { orderId: a2.order.id, organizationId: a.org.id, status: "rejected", method: "etransfer", amount: "12.00", createdAt: NOW - DAY },
      // Hidden org b
      { orderId: b.order.id, organizationId: b.org.id, status: "paid", method: "etransfer", amount: "999.00", createdAt: NOW - DAY },
    ] as never);

    const kpi = await getPaymentKpis(h.db, [a.org.id], {}, { timezone: TZ, now: NOW });
    expect(kpi.collected).toBe(35.75);
    expect(kpi.collectedCount).toBe(2);
    expect(kpi.ordersPaid).toBe(1);
    expect(kpi.previousCollected).toBe(50);
    expect(kpi.toVerify).toEqual({ count: 2, oldestAt: NOW - 2 * DAY });
    expect(kpi.awaiting).toEqual({ count: 3, amount: 65 });
    expect(kpi.overdue).toEqual({ count: 1, amount: 40 });
    expect(kpi.rejectedCount).toBe(1);
    expect(kpi.expired).toEqual({ count: 1, amount: 40 });

    const etransferOnly = await getPaymentKpis(h.db, [a.org.id], {}, { timezone: TZ, now: NOW, method: "etransfer" });
    expect(etransferOnly.collected).toBe(25.5);
    expect(etransferOnly.collectedCount).toBe(1);
    expect(etransferOnly.awaiting).toEqual({ count: 0, amount: 0 });

    const empty = await getPaymentKpis(h.db, [], {}, { timezone: TZ, now: NOW });
    expect(empty.collected).toBe(0);
    expect(empty.toVerify.count).toBe(0);
  });
});

describe("countStripeAttention", () => {
  it("counts stuck, failed, flagged, disputed and event_error stripe payments within visible orgs", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    const oFlagged = await seedOrder(h.db, "active");
    const oDisputed = await seedOrder(h.db, "active");
    const oFallback = await seedOrder(h.db, "active");
    for (const o of [oFlagged, oDisputed, oFallback]) {
      await h.db.update(s.orders).set({ organizationId: a.org.id }).where(eq(s.orders.id, o.order.id));
    }

    const [pErr] = await h.db.insert(s.payments).values({ orderId: a.order.id, status: "paid", method: "stripe", amount: "10.00", createdAt: NOW - 1000 } as never).returning();
    await h.db.insert(s.payments).values([
      { orderId: a.order.id, status: "awaiting_payment", method: "stripe", providerRef: "pi_stuck", amount: "10.00", createdAt: NOW - 300_000 },
      { orderId: oFlagged.order.id, status: "awaiting_payment", method: "stripe", amount: "10.00", createdAt: NOW - 1000 },
      { orderId: oDisputed.order.id, status: "paid", method: "stripe", amount: "10.00", createdAt: NOW - 1000 },
      // Fallback tax alone must NOT be counted by countStripeAttention
      { orderId: oFallback.order.id, status: "paid", method: "stripe", taxSource: "fallback", amount: "10.00", createdAt: NOW - 1000 },
      // Hidden org b
      { orderId: b.order.id, status: "awaiting_payment", method: "stripe", providerRef: "pi_b", amount: "10.00", createdAt: NOW - 300_000 },
    ] as never);

    await h.db.insert(s.stripeEvents).values({ eventId: uid("evt"), type: "payment_intent.succeeded", paymentId: pErr!.id, payload: {}, receivedAt: NOW - 1000, error: "boom" } as never);
    await h.db.insert(s.orderActivities).values([
      { orderId: oFlagged.order.id, type: "payment_failed", note: `${NOTE_AMOUNT_MISMATCH} pi_1`, createdAt: NOW - 10 * DAY },
      { orderId: oDisputed.order.id, type: "payment_disputed", createdAt: NOW - 1000 },
    ] as never);

    expect(await countStripeAttention(h.db, [a.org.id], {}, { timezone: TZ, now: NOW })).toBe(4);
    expect(await countStripeAttention(h.db, [], {}, { timezone: TZ, now: NOW })).toBe(0);
  });
});

describe("getLedgerKpis & getLogKpis", () => {
  it("aggregates ledger amounts in dollars and log/webhook counts with org scoping", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    const [pA] = await h.db.insert(s.payments).values({ orderId: a.order.id, status: "paid", method: "stripe", amount: "100.00", createdAt: NOW - 1000 } as never).returning();
    const [pB] = await h.db.insert(s.payments).values({ orderId: b.order.id, status: "paid", method: "stripe", amount: "200.00", createdAt: NOW - 1000 } as never).returning();

    await h.db.insert(s.ledgerEntries).values([
      { userId: a.user.id, orderId: a.order.id, direction: "credit", type: "payment", amount: "100.00", createdAt: NOW - 1000 },
      { userId: a.user.id, orderId: a.order.id, direction: "debit", type: "refund", amount: "25.50", createdAt: NOW - 1000 },
      { userId: a.user.id, orderId: a.order.id, direction: "debit", type: "discount", amount: "10.00", createdAt: NOW - 1000 },
      { userId: a.user.id, organizationId: a.org.id, direction: "credit", type: "adjustment", amount: "5.50", createdAt: NOW - 1000 },
      { userId: b.user.id, orderId: b.order.id, direction: "credit", type: "payment", amount: "500.00", createdAt: NOW - 1000 },
      // Another client's order-less entry for this client's customer stays hidden.
      { userId: a.user.id, organizationId: b.org.id, direction: "credit", type: "adjustment", amount: "50.00", createdAt: NOW - 1000 },
    ] as never);

    const ledger = await getLedgerKpis(h.db, [a.org.id], {}, { timezone: TZ, now: NOW });
    expect(ledger.payment).toEqual({ amount: 100, count: 1 });
    expect(ledger.refund).toEqual({ amount: 25.5, count: 1 });
    expect(ledger.discount).toEqual({ amount: 10, count: 1 });
    expect(ledger.adjustment).toEqual({ amount: 5.5, count: 1 });
    expect(ledger.net).toBe(70); // (100 + 5.5) - (25.5 + 10)
    expect((await getLedgerKpis(h.db, [], {}, { timezone: TZ, now: NOW })).net).toBe(0);

    await h.db.insert(s.orderActivities).values([
      { orderId: a.order.id, type: "payment_claimed", createdAt: NOW - 1000 },
      { orderId: a.order.id, type: "payment_verified", createdAt: NOW - 1000 },
      { orderId: a.order.id, type: "payment_failed", createdAt: NOW - 1000 },
      { orderId: b.order.id, type: "payment_rejected", createdAt: NOW - 1000 },
    ] as never);
    await h.db.insert(s.stripeEvents).values([
      { eventId: uid("ev1"), type: "charge.succeeded", paymentId: pA!.id, payload: {}, receivedAt: NOW - 1000 },
      { eventId: uid("ev2"), type: "charge.failed", paymentId: pA!.id, payload: {}, receivedAt: NOW - 1000, error: "err" },
      { eventId: uid("ev3"), type: "charge.succeeded", paymentId: pB!.id, payload: {}, receivedAt: NOW - 1000 },
      { eventId: uid("ev4"), type: "unknown", paymentId: null, payload: {}, receivedAt: NOW - 1000, error: "unlinked" },
    ] as never);

    const logsA = await getLogKpis(h.db, [a.org.id], {}, { timezone: TZ, now: NOW });
    expect(logsA).toEqual({ claimed: 1, verified: 1, rejected: 0, failed: 1, events: 4, webhooks: 2, webhookErrors: 1 });
    const logsAll = await getLogKpis(h.db, "all", {}, { timezone: TZ, now: NOW });
    expect(logsAll.webhooks).toBeGreaterThanOrEqual(4);
    expect(await getLogKpis(h.db, [], {}, { timezone: TZ, now: NOW })).toEqual({ claimed: 0, verified: 0, rejected: 0, failed: 0, events: 0, webhooks: 0, webhookErrors: 0 });
  });
});

describe("listPayments", () => {
  it("filters, searches case-insensitively across all dates, overlays reminders and proofs, sorts and scopes", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    const staff = await mkStaff(a.org.id);
    await h.db.update(s.orders).set({ currentOwner: staff.id }).where(eq(s.orders.id, a.order.id));
    await h.db.update(s.users).set({ name: "Asha", email: "asha.pay@example.com" }).where(eq(s.users.id, a.user.id));

    const oldTs = Date.UTC(2025, 0, 5, 12, 0, 0);
    const [pay1] = await h.db.insert(s.payments).values({
      orderId: a.order.id,
      status: "paid",
      method: "etransfer",
      amount: "120.00",
      reference: "REF-XYZ-99",
      proof: { path: `payments/${a.order.id}/1/orig.png`, thumbUrl: "https://cdn.test/t.png", name: "receipt.png" },
      taxSource: "fallback",
      capturedAt: NOW - 500,
      createdAt: oldTs,
    } as never).returning();
    await h.db.insert(s.payments).values({
      orderId: a.order.id,
      status: "awaiting_payment",
      method: "stripe",
      amount: "45.00",
      addonRequest: { selections: [], taxes: [], openTiffins: 1, lines: [], addonSubtotal: 40, taxTotal: 5, amountDue: 45, quotedAt: NOW },
      createdAt: NOW - 1000,
    } as never);
    await h.db.insert(s.payments).values({
      orderId: b.order.id,
      status: "paid",
      method: "cash",
      amount: "88.00",
      reference: "REF-XYZ-99",
      createdAt: NOW - 1000,
    } as never);

    const remKey = uid("rem");
    await h.db.insert(s.relayOutbox).values({
      idempotencyKey: remKey,
      event: "payment_reminder",
      recipientEmail: "asha.pay@example.com",
      stream: "transactional",
      payload: { vars: { payment: { orderCode: a.order.deploymentId } } },
      status: "skipped",
      nextAttemptAt: NOW - 500,
      createdAt: NOW - 500,
    } as never);

    // Search spans all dates (finds oldTs payment by reference) and stays scoped to org A
    const byRef = await listPayments(h.db, [a.org.id], { q: "ref-xyz-99" }, { timezone: TZ, now: NOW }, {
      deliveryState: async (keys) => new Map(keys.map((k) => [k, { key: k, status: "sent", sentAt: NOW - 100, deliveredAt: NOW - 50, bouncedAt: null, complainedAt: null, opens: 1, error: null }])),
      proofView: async (p) => (p ? { thumbUrl: "https://signed/thumb", href: "https://signed/orig" } : null),
    });
    expect(byRef.total).toBe(1);
    expect(byRef.rows[0]).toMatchObject({
      publicId: pay1!.id,
      amount: "120.00",
      isAddon: false,
      proofThumb: "https://signed/thumb",
      proofHref: "https://signed/orig",
      proofName: "receipt.png",
      lastReminder: { status: "sent", at: NOW - 500, deliveredAt: NOW - 50, openedAt: NOW - 100 },
    });

    // Without deliveryState/proofView hooks, skipped maps to "sent" and proofThumb falls back to stored thumbUrl
    const fallback = await listPayments(h.db, [a.org.id], { attention: "fallback", owner: staff.id, basis: "money", sort: "amount", dir: "asc" }, { timezone: TZ, now: NOW });
    expect(fallback.total).toBe(1);
    expect(fallback.rows[0]).toMatchObject({ publicId: pay1!.id, proofThumb: "https://cdn.test/t.png", proofHref: null, lastReminder: { status: "sent", deliveredAt: null, openedAt: null } });

    // Owner "none" excludes owned order; addon row is found with allTime + method filter
    expect((await listPayments(h.db, [a.org.id], { owner: "none" }, { allTime: true, timezone: TZ, now: NOW })).total).toBe(0);
    const addon = await listPayments(h.db, [a.org.id], { method: "stripe", status: "awaiting_payment" }, { timezone: TZ, now: NOW });
    expect(addon.total).toBe(1);
    expect(addon.rows[0]!.isAddon).toBe(true);

    // Empty org scope fails closed
    expect(await listPayments(h.db, [], {}, { allTime: true })).toMatchObject({ rows: [], total: 0 });
  });
});
