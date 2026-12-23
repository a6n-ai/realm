import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ payments: [] as unknown[], ledger: [] as unknown[], condition: undefined as unknown }));

vi.mock("@/lib/services/app-settings.service", () => ({ getAppClock: async () => ({ timezone: "Asia/Singapore", currency: "SGD" }) }));
vi.mock("@/lib/services/payments.service", () => ({
  paymentsService: {
    paymentStats: async () => ({ paidTotal: "20", pending: 1, rejected: 0, thisWeek: 1 }),
    listPage: async (condition: unknown) => {
      state.condition = condition;
      return { items: state.payments, total: state.payments.length, page: 0, size: 25 };
    },
  },
}));
vi.mock("@/lib/services/ledger.service", () => ({
  ledgerService: {
    listPage: async () => ({ items: state.ledger, total: state.ledger.length, page: 0, size: 25 }),
    totals: async () => ({ credit: "20", debit: "5", net: "15" }),
  },
}));

const { paymentsPageData, ledgerPageData } = await import("../payments.page-data");

const payment = {
  publicId: "pay_1",
  createdAt: 1_700_000_000_000,
  status: "pending_verification",
  method: "cash",
  amount: "20.00",
  currency: "SGD",
  reference: null,
  customerName: "Ann",
  customerEmail: "a@x.io",
  customerPublicId: "usr_1",
  bookingPublicId: "bkg_1",
  occurrencePublicId: "occ_1",
  userId: 9n,
};

beforeEach(() => {
  state.payments = [payment];
  state.ledger = [];
  state.condition = undefined;
});

describe("payments page data", () => {
  it("rows carry only rendered columns, with the time pre-formatted", async () => {
    const out = await paymentsPageData("all", {});
    const row = out.rows[0]!;
    expect(Object.keys(row).sort()).toEqual(["amount", "bookingPublicId", "currency", "customerEmail", "customerName", "customerPublicId", "method", "occurrencePublicId", "publicId", "reference", "status", "whenLabel"]);
    expect(JSON.stringify(out, (_k, v) => (typeof v === "bigint" ? "BIGINT" : v))).not.toContain("BIGINT");
  });

  it("all-payments carries stats, pending carries none and pins the status", async () => {
    expect((await paymentsPageData("all", {})).stats).toMatchObject({ pending: 1 });
    const pending = await paymentsPageData("requests", {});
    expect(pending.stats).toBeNull();
    expect(JSON.stringify(state.condition)).toContain("pending_verification");
  });
});

describe("ledger page data", () => {
  it("rows carry only rendered columns and totals are formatted", async () => {
    state.ledger = [{ publicId: "led_1", createdAt: 1_700_000_000_000, direction: "credit", type: "payment", amount: "20.00", currency: "SGD", memo: null, customerName: "Ann", customerEmail: null, customerPublicId: "usr_1", entryUserId: 9n }];
    const out = await ledgerPageData({});
    expect(Object.keys(out.rows[0]!).sort()).toEqual(["amount", "currency", "customerEmail", "customerName", "customerPublicId", "direction", "memo", "publicId", "type", "whenLabel"]);
    expect(out.totals).toEqual({ credit: 20, debit: 5, net: 15, currency: "SGD" });
  });
});
