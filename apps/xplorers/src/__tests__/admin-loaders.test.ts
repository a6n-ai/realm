import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", () => {
  const chain = { validator: (v: (raw: unknown) => unknown) => ({ handler: (fn: (a: { data: unknown }) => unknown) => ({ data: v, fn }) }), handler: (fn: unknown) => ({ fn }) };
  return { createServerFn: () => chain };
});
const calls: string[] = [];
vi.mock("../lib/guarded", () => ({
  guard: vi.fn(async (permission: Record<string, string[]>) => {
    calls.push(`guard ${Object.entries(permission).map(([k, v]) => `${k}:${v.join(",")}`).join(" ")}`);
  }),
  guardAdmin: vi.fn(async () => void calls.push("guardAdmin")),
  staffSession: vi.fn(async () => {
    calls.push("staffSession");
    return { session: { user: { role: "member" } }, user: {} };
  }),
}));
const data = (name: string) => vi.fn(async (..._args: unknown[]) => { calls.push(name); return { name }; });
const customersPageData = data("customersPageData");
const customerPageData = data("customerPageData");
vi.mock("@/lib/customers/customers.page-data", () => ({ customersPageData, customerPageData }));
const paymentsPageData = data("paymentsPageData");
const ledgerPageData = data("ledgerPageData");
vi.mock("@/lib/payments/payments.page-data", () => ({ paymentsPageData, ledgerPageData }));
const walletPayoutsPageData = data("walletPayoutsPageData");
const walletCoinRatePageData = data("walletCoinRatePageData");
const walletLedgerPageData = data("walletLedgerPageData");
vi.mock("@/lib/wallet/wallet.page-data", () => ({ walletPayoutsPageData, walletCoinRatePageData, walletLedgerPageData }));
const ticketsListPageData = data("ticketsListPageData");
vi.mock("@/lib/tickets/tickets.page-data", () => ({ ticketsListPageData }));
const ticketPageData = data("ticketPageData");
vi.mock("@/lib/customer/support.page-data", () => ({ ticketPageData }));

const customers = await import("../lib/customers.fns");
const payments = await import("../lib/payments.fns");
const wallet = await import("../lib/wallet.fns");
const tickets = await import("../lib/tickets.fns");
const run = (fn: unknown, input?: unknown) => (fn as { fn: (args: { data: unknown }) => Promise<unknown> }).fn({ data: input });

// The Next pages asked for the permission first (their layout, then the page) and read nothing before it passed.
const LOADERS = [
  ["loadCustomers", customers.loadCustomers, {}, ["guard user:list"], customersPageData],
  ["loadCustomer", customers.loadCustomer, "usr_1", ["guard user:list"], customerPageData],
  ["checkPaymentsAccess", payments.checkPaymentsAccess, undefined, ["guardAdmin"], null],
  ["loadAllPayments", payments.loadAllPayments, {}, ["guardAdmin"], paymentsPageData],
  ["loadPendingPayments", payments.loadPendingPayments, {}, ["guardAdmin"], paymentsPageData],
  ["loadPaymentsLedger", payments.loadPaymentsLedger, {}, ["guardAdmin"], ledgerPageData],
  ["checkWalletAccess", wallet.checkWalletAccess, undefined, ["guard wallet:read"], null],
  ["loadWalletPayouts", wallet.loadWalletPayouts, undefined, ["guard wallet:read"], walletPayoutsPageData],
  ["loadWalletCoinRate", wallet.loadWalletCoinRate, undefined, ["guard wallet:read"], walletCoinRatePageData],
  ["loadWalletLedger", wallet.loadWalletLedger, {}, ["guard wallet:read"], walletLedgerPageData],
  ["loadTickets", tickets.loadTickets, undefined, ["staffSession"], ticketsListPageData],
  ["loadTicket", tickets.loadTicket, "tkt_1", ["staffSession"], ticketPageData],
] as const;

beforeEach(() => {
  calls.length = 0;
  vi.clearAllMocks();
});

describe("admin loaders", () => {
  it.each(LOADERS)("%s asks for its permission first, then loads", async (name, fn, input, gate, load) => {
    await run(fn, input);
    expect(calls.slice(0, gate.length), name).toEqual(gate);
    if (load) expect(load).toHaveBeenCalled();
  });

  it("no page data runs when the guard throws", async () => {
    const { guardAdmin, guard } = await import("../lib/guarded");
    vi.mocked(guardAdmin).mockRejectedValueOnce(new Error("Forbidden"));
    await expect(run(payments.loadAllPayments, {})).rejects.toThrow("Forbidden");
    vi.mocked(guard).mockRejectedValueOnce(new Error("Forbidden"));
    await expect(run(customers.loadCustomer, "usr_1")).rejects.toThrow("Forbidden");
    expect(paymentsPageData).not.toHaveBeenCalled();
    expect(customerPageData).not.toHaveBeenCalled();
  });

  it("URL values are narrowed to the keys each list reads", () => {
    const narrow = (fn: unknown, raw: unknown) => (fn as { data: (raw: unknown) => Record<string, unknown> }).data(raw);
    expect(narrow(payments.loadAllPayments, { status: "paid", method: "cash", evil: "y", q: "x", page: 3 })).toEqual({ status: "paid", method: "cash", q: "x" });
    expect(narrow(customers.loadCustomers, { status: "active", method: "cash", sort: "name" })).toEqual({ status: "active", sort: "name" });
  });
});
