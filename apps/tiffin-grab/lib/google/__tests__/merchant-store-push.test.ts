import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMerchantSlice } from "../merchant/connection";
import { resolveStore, storeDefaults } from "../merchant/store-settings";
import { currentReturnPolicies, currentShipping, pushBusinessInfo, pushReturnPolicy, pushShipping, pushWebsite, syncStore, type StoreDeps } from "../merchant/store-push";

const api = {
  homepage: vi.fn(),
  claimHomepage: vi.fn(),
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
let busy = false;
const deps: StoreDeps = {
  merchant: slice,
  lock: async () => (busy ? null : async () => {}),
  token: async () => "tok",
  canPublish: () => live,
  api: () => api as never,
};
const values = resolveStore({}, storeDefaults({ origin: "https://tiffingrab.ca", email: "info@tiffingrab.ca", deliveryPrice: 0, cutoffHour: 23, timezone: "America/Toronto" }));
const ctx = { currency: "CAD", cutoffHour: 23, timezone: "America/Toronto" };

beforeEach(async () => {
  blob = {};
  live = true;
  busy = false;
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

  it("sends a changed website, claims it again, and notes when", async () => {
    api.homepage.mockResolvedValue({ claimed: true, uri: "https://www.tiffingrab.ca" });
    await expect(pushWebsite(deps, values)).resolves.toBe("updated");
    expect(api.updateHomepage).toHaveBeenCalledWith("123", "https://tiffingrab.ca");
    expect(api.claimHomepage).toHaveBeenCalledWith("123");
    expect((await slice.get()).pushedAt.website).toBeGreaterThan(0);
  });

  it("leaves a website Google already has alone: rewriting it would unclaim it", async () => {
    api.homepage.mockResolvedValue({ claimed: true, uri: "https://tiffingrab.ca/" });
    await expect(pushWebsite(deps, values)).resolves.toBe("unchanged");
    expect(api.updateHomepage).not.toHaveBeenCalled();
    expect(api.claimHomepage).not.toHaveBeenCalled();
  });

  it("claims a website that is the right address but no longer claimed", async () => {
    api.homepage.mockResolvedValue({ claimed: false, uri: "https://tiffingrab.ca" });
    await expect(pushWebsite(deps, values)).resolves.toBe("claimed");
    expect(api.updateHomepage).not.toHaveBeenCalled();
    expect(api.claimHomepage).toHaveBeenCalledWith("123");
  });

  it("says so when the new address could not be claimed, and what to press", async () => {
    api.homepage.mockResolvedValue({ claimed: true, uri: "https://www.tiffingrab.ca" });
    api.claimHomepage.mockRejectedValue(new Error("not verified"));
    await expect(pushWebsite(deps, values)).rejects.toThrow(/not be claimed.*Claim website/);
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

describe("syncStore", () => {
  const log = async () => (await slice.get()).syncLog.map((l) => l.text);

  it("sends the website, return policy, business info and shipping in turn, logging each", async () => {
    api.returnPolicies.mockResolvedValue([]);
    api.shippingSettings.mockResolvedValue({ etag: "e1", services: [] });
    api.homepage.mockResolvedValue({ claimed: true, uri: "https://www.tiffingrab.ca" });
    const result = await syncStore(deps, values, ctx);
    expect(result).toEqual({ sent: 4, failed: 0, error: null });
    expect(api.updateHomepage).toHaveBeenCalled();
    expect(api.createReturnPolicy).toHaveBeenCalled();
    expect(api.updateBusinessInfo).toHaveBeenCalled();
    expect(api.insertShipping).toHaveBeenCalledWith("123", expect.objectContaining({ etag: "e1" }));
    expect(await log()).toEqual(["Sent website (1/4)", "Sent return policy (2/4)", "Sent customer service and address (3/4)", "Sent delivery (4/4)", "Done: 4 of 4 sent"]);
    expect((await slice.get()).syncStartedAt).toBeNull();
  });

  it("says it is running while it works, so the page can show progress", async () => {
    api.returnPolicies.mockResolvedValue([]);
    api.shippingSettings.mockResolvedValue({ etag: "e1", services: [] });
    const seen: (number | null)[] = [];
    api.updateHomepage.mockImplementation(async () => void seen.push((await slice.get()).syncStartedAt));
    await syncStore(deps, values, ctx);
    expect(seen[0]).not.toBeNull();
  });

  it("carries on after one part is refused, and says which", async () => {
    api.returnPolicies.mockResolvedValue([]);
    api.shippingSettings.mockResolvedValue({ etag: "e1", services: [] });
    api.updateHomepage.mockRejectedValue(new Error("Google refused the website"));
    const result = await syncStore(deps, values, ctx);
    expect(result).toMatchObject({ sent: 3, failed: 1, error: "Google refused the website" });
    expect(await log()).toEqual(["Failed website (1/4): Google refused the website", "Sent return policy (2/4)", "Sent customer service and address (3/4)", "Sent delivery (4/4)", "Done: 3 of 4 sent, with errors"]);
  });

  it("refuses while another sync runs, leaving its log alone", async () => {
    await slice.update({ syncLog: [{ at: 1, text: "earlier run" }] });
    busy = true;
    await expect(syncStore(deps, values, ctx)).rejects.toThrow("already running");
    expect(await log()).toEqual(["earlier run"]);
  });

  it("refuses until Merchant Center is connected, and off the live site", async () => {
    live = false;
    await expect(syncStore(deps, values, ctx)).rejects.toThrow("Only the live site");
    expect(api.updateHomepage).not.toHaveBeenCalled();
  });

  it("logs a website that needed nothing, and counts it as done", async () => {
    api.returnPolicies.mockResolvedValue([]);
    api.shippingSettings.mockResolvedValue({ etag: "e1", services: [] });
    api.homepage.mockResolvedValue({ claimed: true, uri: "https://tiffingrab.ca" });
    await syncStore(deps, values, ctx);
    expect((await slice.get()).syncLog.map((l) => l.text)[0]).toBe("Website already set and claimed (1/4)");
  });
});
