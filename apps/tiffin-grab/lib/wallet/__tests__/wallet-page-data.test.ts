import { beforeEach, describe, expect, it, vi } from "vitest";

const mine = {
  publicId: "pay_1", status: "awaiting_payment", method: "stripe", amount: "12.00", note: null, providerRef: "pi_secret", providerCheckedAt: 5,
  cardBrand: null, cardLast4: null, surchargeAmount: "0", cardPayable: true, addonLines: null,
};
const myBillsPage = vi.fn(async () => ({ items: [{ publicId: "ord_1", payments: [mine] }], page: 0, size: 25, total: 1 }));
const myMoneyLedgerPage = vi.fn(async () => ({ items: [], page: 0, size: 25, total: 0 }));
const myCouponsPage = vi.fn(async () => ({ items: [], page: 0, size: 25, total: 0 }));
const myCouponTotals = vi.fn(async () => ({ uses: 0, saved: "0", lastUsedAt: null }));
vi.mock("@/lib/services/customer-finances.service", () => ({ myBillsPage, myMoneyLedgerPage, myCouponsPage, myCouponTotals }));
const ledgerPage = vi.fn(async () => ({
  items: [{ publicId: "wl_1", direction: "credit", coins: 3, eventType: "seed", sourceType: "order", sourceId: "412", memo: "staff note", createdAt: 1, orderPublicId: "ord_1" }],
  page: 0, size: 25, total: 1,
}));
const earnSpendTotals = vi.fn(async () => ({ earned: 3, spent: 0 }));
vi.mock("@/lib/wallet/wallet.service", () => ({ walletService: { ledgerPage, earnSpendTotals, moneyValue: async (n: number) => n / 10 } }));
vi.mock("@/lib/wallet/display-balance", () => ({ displayBalance: async () => 3 }));
vi.mock("@/lib/wallet/wallet-settings", () => ({ getCoinEarnPct: async () => 5 }));
const listAvailable = vi.fn(async () => []);
vi.mock("@/lib/coupons/coupons.service", () => ({ couponsService: { listAvailable } }));
const settleStaleOnView = vi.fn(async () => {});
vi.mock("@/lib/payments/payment-stripe", () => ({ settleStaleOnView }));
vi.mock("@/lib/payments/stripe", () => ({ stripeMethodAvailable: async () => true }));
vi.mock("@/lib/settings", () => ({ getAppSettings: async () => ({ currency: "CAD", timezone: "America/Toronto" }) }));
const getCustomerUsage = vi.fn(async () => ({ tiffinsDelivered: 1, subscriptionCount: 1, plans: [], totalSpent: "1", totalSaved: "0" }));
vi.mock("@/lib/services/customer-usage.service", () => ({ getCustomerUsage }));
const findOwnedPayment = vi.fn(async (_id: string, _user: string): Promise<unknown> => undefined);
vi.mock("@/lib/account/customer", () => ({ findOwnedPayment }));
const cardCheckoutContext = vi.fn(async () => ({ publishableKey: null, methodLabel: "Card", savedCards: [], prefill: {}, feeNote: null }));
vi.mock("@/lib/payments/card-checkout-context", () => ({ cardCheckoutContext }));
const payPageLines = vi.fn(() => ({ lines: [{ label: "Plan", amount: 10 }], taxLines: [{ label: "HST", amount: 1.3 }], total: 11.3 }));
vi.mock("@/lib/billing/pay-lines", () => ({ payPageLines }));

const { walletPageData } = await import("../wallet.page-data");
const { payPageData } = await import("@/lib/payments/pay.page-data");

beforeEach(() => vi.clearAllMocks());

describe("walletPageData", () => {
  it("reads only the open tab, for the given user", async () => {
    const { data } = await walletPageData(7n, { tab: "transactions" });
    expect(data.tab).toBe("transactions");
    expect((myMoneyLedgerPage.mock.calls[0] as unknown[])[0]).toBe(7n);
    expect(getCustomerUsage).toHaveBeenCalledWith(7n, 0, expect.any(Number));
    for (const read of [ledgerPage, listAvailable, myBillsPage]) expect(read).not.toHaveBeenCalled();
  });

  it("sends a coin row without its internal source id or memo", async () => {
    const { data } = await walletPageData(7n, {});
    if (data.tab !== "coins") throw new Error(data.tab);
    expect(Object.keys(data.ledger.items[0]!).sort()).toEqual(["coins", "createdAt", "direction", "eventType", "publicId", "sourceType"]);
    expect(ledgerPage.mock.calls[0]).toEqual([7n, undefined, expect.anything()]);
  });

  it("keeps card references on the server, and hands the settle check the full rows to run later", async () => {
    const { data, settle } = await walletPageData(7n, { tab: "bills" });
    expect(JSON.stringify(data)).not.toContain("pi_secret");
    expect(settleStaleOnView).not.toHaveBeenCalled();
    await settle!();
    expect(settleStaleOnView).toHaveBeenCalledWith([mine]);
  });
});

describe("payPageData", () => {
  it("is nothing for a payment the session user does not own, and reads no card context", async () => {
    expect(await payPageData("usr_me", "pay_theirs", false)).toBeNull();
    expect(findOwnedPayment).toHaveBeenCalledWith("pay_theirs", "usr_me");
    expect(cardCheckoutContext).not.toHaveBeenCalled();
  });

  it("shows the server's own total and no stored reference", async () => {
    findOwnedPayment.mockResolvedValueOnce({
      pay: { id: 1n, status: "awaiting_payment", method: "stripe", amount: "11.30", providerRef: "pi_secret", proofKey: "proof-key", expiresAt: null },
      order: { id: 2n, deploymentId: "D-1", postalCode: "M5V", status: "active" },
      meal: "Regular",
      plan: "Veg",
    });
    const data = (await payPageData("usr_me", "pay_1", true))!;
    expect(data).toMatchObject({ total: 11.3, amountCents: 1130, isReturn: true, paymentId: "pay_1", lines: [{ label: "Plan", amount: 10 }, { label: "HST", amount: 1.3 }] });
    const sent = JSON.stringify(data);
    for (const secret of ["pi_secret", "proof-key"]) expect(sent).not.toContain(secret);
  });
});
