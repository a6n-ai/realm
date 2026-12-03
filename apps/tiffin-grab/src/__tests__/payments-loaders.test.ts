import { beforeEach, describe, expect, it, vi } from "vitest";

// A server function is its handler here: what it returns is what reaches the browser.
vi.mock("@tanstack/react-start", () => {
  const chain = { validator: () => chain, handler: (fn: unknown) => fn };
  return { createServerFn: () => chain };
});
const granted = new Set<string>();
vi.mock("@/lib/auth/guards", () => ({
  can: async (perm: Record<string, string[]>) => granted.has(Object.values(perm)[0]![0]!),
  requirePagePermission: vi.fn(),
}));
const guard = vi.fn();
vi.mock("../lib/guarded", () => ({ guard }));
const deferred: Array<() => unknown> = [];
vi.mock("next/server", () => ({ after: (task: () => unknown) => void deferred.push(task) }));
vi.mock("@/app/(dashboard)/dashboard/payments/payments-frame", () => ({ PaymentsFrame: () => null }));
vi.mock("@/components/dashboard/stat-cards", () => ({ StatCards: () => null, StatCardsSkeleton: () => null }));
vi.mock("@/lib/list/facet-options", () => ({ loadOwnerOptions: async () => [] }));
vi.mock("@/lib/list/default-month", () => ({
  withDefaultMonth: async (sp: object) => sp,
  withListDates: async (sp: object) => sp,
  epochBoundsWhere: () => undefined,
}));

const stripeRows = [{ publicId: "pay_1", method: "stripe", status: "awaiting_payment" }];
vi.mock("@/lib/payments/payments-list.service", () => ({
  OVERDUE_DAYS: 3,
  listPayments: async () => ({ rows: stripeRows, total: 1, page: 0, size: 25, sort: { column: "time", dir: "desc" } }),
  getPaymentKpis: async () => ({
    range: { from: 0, to: 86_400_000 },
    collected: 10,
    collectedCount: 1,
    previousCollected: 5,
    ordersPaid: 1,
    overdue: { count: 0, amount: 0 },
    toVerify: { count: 1, oldestAt: 0 },
    awaiting: { count: 2, amount: 20 },
    expired: { count: 1, amount: 5 },
    rejectedCount: 0,
  }),
  countStripeAttention: async () => 1,
  getLedgerKpis: async () => ({ payment: { amount: 1, count: 1 }, refund: { amount: 0, count: 0 }, discount: { amount: 0, count: 0 }, adjustment: { amount: 0, count: 0 }, net: 1 }),
  getLogKpis: async () => ({ events: 3, claimed: 1, webhooks: 2, verified: 0, rejected: 0, webhookErrors: 2, failed: 0 }),
}));
const settleStaleOnView = vi.fn();
vi.mock("@/lib/payments/payment-stripe", () => ({ settleStaleOnView }));
vi.mock("@/lib/payments/stripe", () => ({ stripeRuntime: async () => ({ stripe: { key: "client-canary" }, cfg: { livemode: true, secret: "cfg-canary" } }) }));

const activity = { publicId: "oac_1", createdAt: 2, type: "payment_claimed", note: "sent", actorEmail: "a@test.invalid", orderPublicId: "ord_1" };
const failed = { eventId: "evt_failed", receivedAt: 3, type: "x", error: "boom", processedAt: null, paymentPublicId: null, orderPublicId: null };
const handled = { eventId: "evt_handled", receivedAt: 1, type: "y", error: "amount", processedAt: 5, paymentPublicId: "pay_9", orderPublicId: "ord_9" };
vi.mock("@/db/client", () => ({
  db: {
    select: (fields: Record<string, unknown>) => {
      let rows: unknown[] = "eventId" in fields ? [failed, handled] : "note" in fields ? [activity] : [];
      const chain: Record<string, unknown> = {
        from: (table: object) => {
          if ("total" in fields) rows = [{ total: "eventId" in table ? 2 : 1 }];
          return chain;
        },
        then: (done: (v: unknown) => unknown) => Promise.resolve(rows).then(done),
      };
      for (const step of ["innerJoin", "leftJoin", "where", "orderBy", "limit", "offset"]) chain[step] = () => chain;
      return chain;
    },
  },
}));

const fns = await import("../lib/payments.fns");
const { PAYMENT_CARD_ICONS } = await import("../components/payment-card-icons");
type Out = Record<string, unknown> & { cards: { icon?: string }[]; rows: Record<string, unknown>[] };
const run = (fn: unknown) => (fn as (args: { data: unknown }) => Promise<Out>)({ data: {} });
const tabs = ["loadPaymentRequests", "loadAllPayments", "loadStripePayments", "loadLedger", "loadProviderLogs"] as const;

beforeEach(() => {
  vi.clearAllMocks();
  granted.clear();
  deferred.length = 0;
});

describe("payments loaders", () => {
  it.each(tabs)("%s needs finance:manage and names an icon the browser can draw on every card", async (name) => {
    const { cards } = await run(fns[name]);
    expect(guard).toHaveBeenCalledWith({ finance: ["manage"] });
    expect(cards).toHaveLength(5);
    for (const card of cards) expect(Object.keys(PAYMENT_CARD_ICONS)).toContain(card.icon);
  });

  it("offers refunds only with finance:refund, and sends nothing of the Stripe config but livemode", async () => {
    const out = await run(fns.loadStripePayments);
    expect(out.canRefund).toBe(false);
    expect(out.livemode).toBe(true);
    expect(JSON.stringify(out)).not.toMatch(/canary/);
    granted.add("refund");
    expect((await run(fns.loadStripePayments)).canRefund).toBe(true);
  });

  it("settles stale card payments after answering, as the Next page does", async () => {
    await run(fns.loadStripePayments);
    expect(settleStaleOnView).not.toHaveBeenCalled();
    await deferred[0]!();
    expect(settleStaleOnView).toHaveBeenCalledWith(stripeRows);
  });

  it("merges order activity and Stripe events newest first, offering the right retry on each", async () => {
    const { rows, total } = await run(fns.loadProviderLogs);
    expect(total).toBe(3);
    expect(rows.map((r) => [r.key, r.failedEventId, r.checkPaymentId])).toEqual([
      ["evt_failed", "evt_failed", null],
      ["oac_1", null, null],
      ["evt_handled", null, "pay_9"],
    ]);
  });
});
