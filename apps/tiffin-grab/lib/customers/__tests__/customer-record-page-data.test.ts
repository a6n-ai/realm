// @vitest-db
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NotFoundError } from "@foundry/commons";
import type { CustomerProfile } from "../customer-record.page-data";

const ALL = ["customer:read", "customer:write", "customer:manage", "notification:write", "order:read", "finance:read", "wallet:read", "wallet:give", "inquiry:read"];
const grants = new Set<string>();
const without = (grant: string) => {
  grants.clear();
  for (const g of ALL) if (g !== grant) grants.add(g);
};
vi.mock("@/lib/auth/guards", () => ({ can: async (p: Record<string, string[]>) => Object.entries(p).every(([r, actions]) => actions.every((a) => grants.has(`${r}:${a}`))) }));

const profile = { id: 42n, publicId: "usr_1", name: "Ravi", email: "ravi@example.test", emailVerified: true, phone: null, role: "user", createdAt: 1_700_000_000_000, addressLine: "1 Main", city: "Brampton", province: "ON", postalCode: "L6Y", locale: "en" } as unknown as CustomerProfile;
const getCustomerOrders = vi.fn(async () => [{ status: "active", createdAt: 1_700_000_000_000 }]);
const getCustomerSpend = vi.fn(async () => ({ lifetimeSpend: 987_654, firstOrderAt: 1_700_000_000_000 }));
const getCustomerPayments = vi.fn(async () => ({ payment: { totalPaid: "876543", pendingCount: 1, lastMethod: "etransfer", orderId: 7n } }));
const getCustomerInquiries = vi.fn(async () => []);
vi.mock("@/lib/services/customers.service", () => ({
  getCustomerProfile: async (id: string) => {
    if (id !== "usr_1") throw new NotFoundError("Customer not found");
    return profile;
  },
  getCustomerOrders, getCustomerSpend, getCustomerPayments, getCustomerInquiries,
}));
const balance = vi.fn(async () => 555);
vi.mock("@/lib/wallet/wallet.service", () => ({ walletService: { balance } }));
vi.mock("@/lib/wallet/wallet-balances.service", () => ({ currentRate: async () => 0.1 }));
vi.mock("@/lib/services/addresses.service", () => ({ addressScopeFor: async () => ({}), addressService: { list: async () => [] } }));
vi.mock("@/lib/settings", () => ({ getAppSettings: async () => ({ timezone: "America/Toronto", currency: "CAD" }) }));
const selects = vi.fn();
vi.mock("@/db/client", () => {
  const chain = { from: () => chain, innerJoin: () => chain, where: async () => [{ planEnd: "2026-12-31" }] };
  return { db: { select: () => (selects(), chain) } };
});

const { customerHeaderData, customerHiddenTabs, customerOverviewData, customerProfile } = await import("../customer-record.page-data");

const keys = async () => (await customerHeaderData(profile)).cards.map((c) => c.key);

beforeEach(() => {
  vi.clearAllMocks();
  without("");
});

describe("customer record data", () => {
  it("an unknown id is no customer", async () => {
    expect(await customerProfile("usr_nope")).toBeNull();
    expect((await customerProfile("usr_1"))?.publicId).toBe("usr_1");
  });

  it("with every permission shows every card and section, with no internal id", async () => {
    expect(await keys()).toEqual(["orders", "active", "spend", "coins", "last"]);
    expect(selects).toHaveBeenCalled();
    const overview = await customerOverviewData(profile);
    expect(overview.payment).toEqual({ totalPaid: "876543", pendingCount: 1, lastMethod: "etransfer" });
    expect(overview.contact).toMatchObject({ email: "ravi@example.test" });
    // A bigint would make this throw.
    const header = await customerHeaderData(profile);
    expect(() => JSON.stringify([header, overview])).not.toThrow();
    expect(await customerHiddenTabs()).toEqual([]);
  });

  it("without order:read queries no order or plan end", async () => {
    without("order:read");
    expect(await keys()).toEqual(["spend", "coins"]);
    expect(getCustomerOrders).not.toHaveBeenCalled();
    expect(selects).not.toHaveBeenCalled();
    expect(await customerHiddenTabs()).toEqual(["/orders", "/renewals"]);
  });

  it("without finance:read queries no spend or payment", async () => {
    without("finance:read");
    const header = await customerHeaderData(profile);
    const overview = await customerOverviewData(profile);
    expect(getCustomerSpend).not.toHaveBeenCalled();
    expect(getCustomerPayments).not.toHaveBeenCalled();
    expect(overview.payment).toBeNull();
    expect(JSON.stringify([header, overview])).not.toMatch(/987,?654|876543/);
  });

  it("without wallet:read reads no balance and hides the tab", async () => {
    without("wallet:read");
    grants.delete("wallet:give");
    const header = await customerHeaderData(profile);
    expect(balance).not.toHaveBeenCalled();
    expect(header.give).toBeNull();
    expect(JSON.stringify(header)).not.toContain("555");
    expect(await customerHiddenTabs()).toEqual(["/wallet"]);
  });

  it("offers coins, invite, contact editing and inquiries only with their permission", async () => {
    without("wallet:give");
    expect((await customerHeaderData(profile)).give).toBeNull();
    without("notification:write");
    expect((await customerHeaderData(profile)).canInvite).toBe(false);
    without("customer:manage");
    expect((await customerOverviewData(profile)).contact).toBeNull();
    without("inquiry:read");
    vi.clearAllMocks();
    expect((await customerOverviewData(profile)).inquiries).toBeNull();
    expect(getCustomerInquiries).not.toHaveBeenCalled();
  });
});
