import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMerchantSlice } from "../merchant/connection";
import { resolveStore, storeDefaults } from "../merchant/store-settings";
import { currentReturnPolicies, currentShipping, pushBusinessInfo, pushReturnPolicy, pushShipping, pushWebsite, type StoreDeps } from "../merchant/store-push";

const api = {
  updateHomepage: vi.fn(),
  updateBusinessInfo: vi.fn(),
  returnPolicies: vi.fn(),
  createReturnPolicy: vi.fn(),
  deleteReturnPolicy: vi.fn(),
  shippingSettings: vi.fn(),
  insertShipping: vi.fn(),
};
let blob: Record<string, unknown>;
const slice = createMerchantSlice({ store: { get: async () => structuredClone(blob), set: async (next) => void (blob = next) } });
let live: boolean;
const deps: StoreDeps = {
  merchant: slice,
  token: async () => "tok",
  canPublish: () => live,
  api: () => api as never,
};
const values = resolveStore({}, storeDefaults({ origin: "https://tiffingrab.ca", email: "info@tiffingrab.ca", deliveryPrice: 0, cutoffHour: 23, timezone: "America/Toronto" }));
const ctx = { currency: "CAD", cutoffHour: 23, timezone: "America/Toronto" };

beforeEach(async () => {
  blob = {};
  live = true;
  Object.values(api).forEach((f) => f.mockReset());
  await slice.update({ installed: true, accountId: "123", dataSource: "accounts/123/dataSources/9" });
});

describe("store pushes", () => {
  it("refuses until Merchant Center is connected, and off the live site", async () => {
    await slice.update({ accountId: null });
    await expect(pushWebsite(deps, values)).rejects.toThrow("Connect Merchant Center first");
    await slice.update({ accountId: "123" });
    live = false;
    await expect(pushWebsite(deps, values)).rejects.toThrow("Only the live site");
    expect(api.updateHomepage).not.toHaveBeenCalled();
  });

  it("sends the website and notes when", async () => {
    await pushWebsite(deps, values);
    expect(api.updateHomepage).toHaveBeenCalledWith("123", "https://tiffingrab.ca");
    expect((await slice.get()).pushedAt.website).toBeGreaterThan(0);
  });

  it("sends business info with only the parts it carries masked", async () => {
    await pushBusinessInfo(deps, values);
    expect(api.updateBusinessInfo).toHaveBeenCalledWith("123", { customerService: { uri: "https://tiffingrab.ca/contact", email: "info@tiffingrab.ca" } }, "customerService");
  });

  it("replaces Canada's default return policy, leaving labelled and other countries' policies alone", async () => {
    api.returnPolicies.mockResolvedValue([
      { name: "accounts/123/onlineReturnPolicies/1", countries: ["CA"] },
      { name: "accounts/123/onlineReturnPolicies/2", countries: ["CA"], label: "holiday" },
      { name: "accounts/123/onlineReturnPolicies/3", countries: ["US"] },
    ]);
    await pushReturnPolicy(deps, values);
    expect(api.deleteReturnPolicy.mock.calls).toEqual([["accounts/123/onlineReturnPolicies/1"]]);
    expect(api.createReturnPolicy).toHaveBeenCalledWith("123", { countries: ["CA"], returnPolicyUri: "https://tiffingrab.ca/refund-policy", policy: { type: "NO_RETURNS" } });
    expect((await slice.get()).pushedAt.returnPolicy).toBeGreaterThan(0);
  });

  it("says the old policy is gone when the new one is refused", async () => {
    api.returnPolicies.mockResolvedValue([{ name: "accounts/123/onlineReturnPolicies/1", countries: ["CA"] }]);
    api.createReturnPolicy.mockRejectedValue(new Error("Google refused"));
    await expect(pushReturnPolicy(deps, values)).rejects.toThrow(/removed.*Google refused/);
  });

  it("shows the Canadian default policy now in Merchant Center", async () => {
    api.returnPolicies.mockResolvedValue([{ name: "n1", countries: ["CA"], returnPolicyUri: "https://x.ca/r", policy: { type: "NO_RETURNS" } }, { name: "n2", countries: ["US"] }]);
    await expect(currentReturnPolicies(deps)).resolves.toEqual([{ name: "n1", countries: ["CA"], returnPolicyUri: "https://x.ca/r", policy: { type: "NO_RETURNS" } }]);
  });

  it("replaces the shipping setup only when it is as the admin last saw it", async () => {
    api.shippingSettings.mockResolvedValue({ etag: "e1", services: [{ serviceName: "Old" }] });
    await expect(currentShipping(deps)).resolves.toMatchObject({ etag: "e1" });
    await pushShipping(deps, values, { ...ctx, etag: "e1" });
    expect(api.insertShipping).toHaveBeenCalledWith("123", expect.objectContaining({ etag: "e1", services: [expect.objectContaining({ serviceName: "Standard delivery" })] }));
    expect((await slice.get()).pushedAt.shipping).toBeGreaterThan(0);
  });

  it("refuses to replace shipping that changed in Merchant Center since it was shown", async () => {
    api.shippingSettings.mockResolvedValue({ etag: "e2", services: [] });
    await expect(pushShipping(deps, values, { ...ctx, etag: "e1" })).rejects.toThrow(/changed/);
    expect(api.insertShipping).not.toHaveBeenCalled();
  });
});
