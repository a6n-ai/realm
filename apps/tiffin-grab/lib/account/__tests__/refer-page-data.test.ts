import { describe, expect, it, vi } from "vitest";

const getReferralSummary = vi.fn(async () => ({ code: "MINE", friends: [] }));
const displayBalance = vi.fn(async () => 5);
vi.mock("@/lib/referrals/referrals.service", () => ({ getReferralSummary }));
vi.mock("@/lib/wallet/display-balance", () => ({ displayBalance }));
vi.mock("@/lib/settings", () => ({ getAppSettings: async () => ({ currency: "CAD" }) }));
vi.mock("@/lib/wallet/wallet.service", () => ({ walletService: { moneyValue: async () => 2.5 } }));
vi.mock("@/lib/referrals/offer", () => ({ activeCoinRate: async () => null }));

const { referPageData } = await import("../refer.page-data");

describe("referPageData", () => {
  it("reads the code, friends and balance of the given user only", async () => {
    expect(await referPageData(7n)).toEqual({ summary: { code: "MINE", friends: [] }, wallet: { coins: 5, dollars: 2.5 }, rate: null });
    expect(getReferralSummary).toHaveBeenCalledWith(7n);
    expect(displayBalance).toHaveBeenCalledWith(7n);
  });
});
