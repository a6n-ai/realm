// @vitest-db
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CustomerProfile } from "../customer-record.page-data";

const ALL = ["order:read", "finance:read", "wallet:read", "inquiry:read"];
const grants = new Set<string>();
const without = (grant: string) => {
  grants.clear();
  for (const g of ALL) if (g !== grant) grants.add(g);
};
vi.mock("@/lib/auth/guards", () => ({ can: async (p: Record<string, string[]>) => Object.entries(p).every(([r, actions]) => actions.every((a) => grants.has(`${r}:${a}`))) }));

const event = (kind: "wallet" | "inquiry" | "address", at: number) => ({ id: `${kind}:1`, kind, label: `${kind} event`, at });
const listCustomerOrderActivities = vi.fn(async (..._a: unknown[]) => [
  { publicId: "act_1", type: "created", note: null, fromStatus: null, toStatus: null, createdAt: 5, createdBy: 9n, actorName: "Asha", actorEmail: null, actorRole: "admin", orderPublicId: "ord_1", deploymentId: "TG-1" },
]);
vi.mock("@/lib/orders/orders.service", () => ({ listCustomerOrderActivities }));
const order = (status: string) => ({ id: 77n, publicId: `ord_${status}`, deploymentId: "TG-1", status, addressLine: "1 Main", addressUnit: null, city: "Brampton", postalCode: "L6Y", deliveryInstructions: null });
const getCustomerOrders = vi.fn(async (..._a: unknown[]) => [order("active"), order("cancelled")]);
const getCustomerPayments = vi.fn(async () => ({ orderCount: 2, payment: { totalPaid: 876543, paidCount: 1, lastPaidAt: null, outstanding: { count: 0, amount: 0 }, refunded: 0, lastDeliveredDate: null } }));
const getCustomerInquiries = vi.fn(async () => []);
const walletTimeline = vi.fn(async () => [event("wallet", 3)]);
const planAddressTimeline = vi.fn(async () => []);
vi.mock("@/lib/services/customers.service", () => ({
  getCustomerOrders, getCustomerPayments, getCustomerInquiries, walletTimeline, planAddressTimeline,
  inquiryTimeline: () => [event("inquiry", 9)],
  addressTimeline: async () => [event("address", 1)],
  upcomingAddressChanges: async () => [],
}));
const listPayments = vi.fn(async () => ({ rows: [], total: 0, page: 1, size: 25, sort: { column: "time", dir: "desc" } }));
vi.mock("@/lib/payments/payments-list.service", () => ({ listPayments }));
const customerWalletStats = vi.fn(async () => ({ balance: 5, redeemed: 0, earned: 5, value: 1, rate: 0.2, last: null }));
vi.mock("@/lib/wallet/wallet-balances.service", () => ({ customerWalletStats }));
const walletLedgerRows = vi.fn(async (..._a: unknown[]) => ({ rows: [], total: 0 }));
vi.mock("@/lib/wallet/wallet-ledger.service", () => ({ walletLedgerRows }));
const friend = { publicId: "usr_2", name: "Ravi", status: "rewarded", friendCoins: 314159, referrerCoins: 271828, joinedAt: 5 };
vi.mock("@/lib/referrals/referrals.service", () => ({ getReferralInfo: async () => ({ code: "ABC", referredBy: null, referredCount: 1, friends: [friend] }) }));
vi.mock("@/lib/settings", () => ({ getAppSettings: async () => ({ timezone: "America/Toronto", currency: "CAD" }) }));
const selects = vi.fn();
vi.mock("@/db/client", () => {
  const chain = { from: () => chain, where: async () => [] };
  return { db: { selectDistinct: () => (selects(), chain) } };
});

const { customerActivity, customerOrdersData, customerPaymentCards, customerPaymentTable, customerReferrals, customerWalletCards, customerWalletRows } = await import("../customer-tabs.page-data");

const profile = { id: 42n, publicId: "usr_1" } as unknown as CustomerProfile;
const types = async () => (await customerActivity(profile)).map((r) => r.type);

beforeEach(() => {
  vi.clearAllMocks();
  without("");
});

describe("customer record tabs", () => {
  it("sends referral coins only with wallet:read", async () => {
    expect(await customerReferrals(profile)).toMatchObject({ earned: 271828, referral: { friends: [{ friendCoins: 314159, referrerCoins: 271828 }] } });
    without("wallet:read");
    const hidden = await customerReferrals(profile);
    expect(JSON.stringify(hidden)).not.toMatch(/314159|271828/);
    expect(hidden).toMatchObject({ earned: null, referral: { code: "ABC", friends: [{ name: "Ravi", friendCoins: null, referrerCoins: null }] } });
  });

  it("activity merges order and account events, newest account event first, with no internal id", async () => {
    const rows = await customerActivity(profile);
    expect(rows.map((r) => r.type)).toEqual(["created", "account_inquiry", "account_wallet", "account_address"]);
    // A bigint would make this throw.
    expect(() => JSON.stringify(rows)).not.toThrow();
    expect(rows[0]).toMatchObject({ createdBy: true, order: { publicId: "ord_1", label: "TG-1" } });
  });

  it("activity reads each part only with its own permission", async () => {
    without("wallet:read");
    expect(await types()).not.toContain("account_wallet");
    expect(walletTimeline).not.toHaveBeenCalled();
    without("inquiry:read");
    vi.clearAllMocks();
    expect(await types()).not.toContain("account_inquiry");
    expect(getCustomerInquiries).not.toHaveBeenCalled();
    without("order:read");
    vi.clearAllMocks();
    expect(await types()).not.toContain("created");
    for (const query of [listCustomerOrderActivities, getCustomerOrders, planAddressTimeline]) expect(query).not.toHaveBeenCalled();
    without("finance:read");
    await types();
    expect(listCustomerOrderActivities.mock.calls[0]![1]).toEqual({ finance: false });
  });

  it("orders without finance:read query no payment", async () => {
    without("finance:read");
    const data = await customerOrdersData(profile, {});
    expect(getCustomerOrders.mock.calls[0]![1]).toEqual({ withPayments: false });
    expect(await customerPaymentCards(profile)).toBeNull();
    expect(await customerPaymentTable(profile, {})).toBeNull();
    expect(getCustomerPayments).not.toHaveBeenCalled();
    expect(listPayments).not.toHaveBeenCalled();
    expect(() => JSON.stringify(data)).not.toThrow();
  });

  it("orders show the payments with finance:read, and the active filter", async () => {
    expect((await customerPaymentCards(profile))!.map((c) => c.key)).toEqual(["paid", "outstanding", "refunded", "delivered"]);
    expect((await customerPaymentTable(profile, { status: "paid" }))!.total).toBe(0);
    expect((await customerOrdersData(profile, { status: "active" })).orders.map((o) => o.status)).toEqual(["active"]);
    expect((await customerOrdersData(profile, { status: "nonsense" })).orders).toHaveLength(2);
  });

  it("wallet without wallet:read queries nothing", async () => {
    without("wallet:read");
    expect(await customerWalletCards(profile)).toBeNull();
    expect(await customerWalletRows(profile, {})).toBeNull();
    for (const query of [customerWalletStats, walletLedgerRows, selects]) expect(query).not.toHaveBeenCalled();
    without("");
    expect((await customerWalletRows(profile, { sort: "nonsense", direction: "sideways" }))!.sort).toEqual({ column: "time", dir: "desc" });
    expect(selects).toHaveBeenCalled();
  });
});
