import { beforeEach, describe, expect, it, vi } from "vitest";
import { isNotFound } from "@tanstack/react-router";

const state = vi.hoisted(() => ({ role: "admin", customer: null as unknown, spent: [] as unknown[] }));
const getCustomer360 = vi.hoisted(() => vi.fn());
const coinsForFamily = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth/session", () => ({ getSession: async () => ({ user: { id: "u1", role: state.role } }) }));
vi.mock("@/lib/services/app-settings.service", () => ({ getAppClock: async () => ({ timezone: "Asia/Singapore", currency: "SGD" }) }));
vi.mock("@/lib/services/customers.service", () => ({
  getCustomer360,
  customerStats: async () => ({ total: 2, active: 1, withBookings: 1, newThisWeek: 0 }),
  listCustomersPage: async () => ({ items: state.spent, total: state.spent.length, page: 0, size: 25 }),
}));
vi.mock("@/lib/services/wallet.service", () => ({ walletService: { coinsForFamily } }));
vi.mock("@/lib/services/personalization.service", () => ({ personalizationService: { listAnswersForUser: async () => [] } }));

const { customerPageData, customersPageData } = await import("../customers.page-data");

const profile = { publicId: "usr_1", name: "Ann", username: "ann", email: "a@x.io", phone: null, status: "active", createdAt: 1_700_000_000_000, friendCount: 1 };
const booking = { publicId: "bkg_1", classTitle: "Robotics", occurrencePublicId: "occ_1", occursOn: "2026-12-01", seats: 1, status: "confirmed", total: 20, createdAt: 1 };
const payment = { publicId: "pay_1", createdAt: 1_700_000_000_000, status: "paid", method: "cash", reference: null, amount: "20.00", currency: "SGD", bookingPublicId: "bkg_1" };
const ledger = { publicId: "led_1", createdAt: 1_700_000_000_000, direction: "credit", type: "payment", amount: "20.00", currency: "SGD", memo: null };

beforeEach(() => {
  state.role = "admin";
  state.spent = [];
  getCustomer360.mockReset().mockImplementation(async (_id: string, include: { bookings: boolean; payments: boolean; ledger: boolean }) => ({
    profile,
    bookings: include.bookings ? [booking] : [],
    payments: include.payments ? [payment] : [],
    ledger: include.ledger ? [ledger] : [],
  }));
  coinsForFamily.mockReset().mockResolvedValue({ balance: 5, held: 1, value: "$5", recent: [{ publicId: "wal_1", memo: "secret memo" }] });
});

describe("customer page data", () => {
  it("an admin gets bookings, payments and ledger", async () => {
    const out = await customerPageData("usr_1");
    expect(getCustomer360).toHaveBeenCalledWith("usr_1", { bookings: true, payments: true, ledger: true });
    expect(out.bookings).toHaveLength(1);
    expect(out.payments).toHaveLength(1);
    expect(out.ledger).toHaveLength(1);
    expect(out.canAdjust).toBe(true);
  });

  it("a member gets bookings but no payments or ledger, and those queries do not run", async () => {
    state.role = "member";
    const out = await customerPageData("usr_1");
    expect(getCustomer360).toHaveBeenCalledWith("usr_1", { bookings: true, payments: false, ledger: false });
    expect(out.bookings).toHaveLength(1);
    expect("payments" in out).toBe(false);
    expect("ledger" in out).toBe(false);
    expect(out.canAdjust).toBe(false);
  });

  it("a role with none of the permissions gets only the profile", async () => {
    state.role = "guest";
    const out = await customerPageData("usr_1");
    expect(getCustomer360).toHaveBeenCalledWith("usr_1", { bookings: false, payments: false, ledger: false });
    expect(JSON.stringify(out)).not.toMatch(/Robotics|pay_1|led_1/);
    expect("bookings" in out).toBe(false);
    expect(coinsForFamily).not.toHaveBeenCalled();
    expect(out.coins).toBeNull();
  });

  it("coins carry only balance, held and value", async () => {
    const out = await customerPageData("usr_1");
    expect(out.coins).toEqual({ balance: 5, held: 1, value: "$5" });
    expect(JSON.stringify(out)).not.toContain("secret memo");
  });

  it("an unknown customer is not found", async () => {
    getCustomer360.mockResolvedValue(null);
    const thrown = await customerPageData("usr_x").then(() => null, (e: unknown) => e);
    expect(isNotFound(thrown)).toBe(true);
  });
});

describe("customers list page data", () => {
  it("returns only what the table renders", async () => {
    state.spent = [{ publicId: "usr_1", name: "Ann", username: "ann", email: "a@x.io", phone: null, status: "active", createdAt: 1_700_000_000_000, bookingCount: 1, totalSpent: "20.00", lastBookingAt: null, internal: "nope" }];
    const out = await customersPageData({});
    expect(Object.keys(out.rows[0]!).sort()).toEqual(["bookingCount", "email", "joinedLabel", "lastBookingLabel", "name", "phone", "publicId", "status", "totalSpent", "username"]);
  });
});
