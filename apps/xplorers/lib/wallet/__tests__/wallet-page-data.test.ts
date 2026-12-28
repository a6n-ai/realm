import { describe, expect, it, vi } from "vitest";

const rows = vi.hoisted(() => ({
  ledger: [{ publicId: "wal_1", createdAt: 1_700_000_000_000, direction: "credit", eventType: "first_booking", sourceType: "event", coins: 5, memo: null, name: "Ann", email: "a@x.io", bookingPublicId: null, userId: 9n }],
}));
vi.mock("@/lib/services/app-settings.service", () => ({ getAppClock: async () => ({ timezone: "Asia/Singapore", currency: "SGD" }), getMaxWalletBalance: async () => null }));
vi.mock("@/lib/services/wallet.service", () => ({ EVENT_LABELS: { first_booking: "First booking" }, PAYOUT_EVENTS: [], walletService: {} }));
vi.mock("@/db/d1/client", () => {
  const chain = (result: unknown) => {
    const c: Record<string, unknown> = {};
    for (const k of ["from", "leftJoin", "orderBy", "limit", "offset", "where"]) c[k] = () => c;
    c.then = (res: (v: unknown) => unknown) => Promise.resolve(result).then(res);
    return c;
  };
  let n = 0;
  return { db: { select: () => chain(n++ % 2 === 0 ? rows.ledger : [{ total: 1 }]) } };
});

const { walletLedgerPageData } = await import("../wallet.page-data");

describe("wallet ledger page data", () => {
  it("rows carry only what the ledger table renders", async () => {
    const out = await walletLedgerPageData({});
    expect(Object.keys(out.rows[0]!).sort()).toEqual(["coins", "direction", "eventLabel", "memo", "orderHref", "orderLabel", "publicId", "sourceType", "when", "who"]);
    expect(out.total).toBe(1);
  });
});
