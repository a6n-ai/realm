import { describe, expect, it, vi } from "vitest";

// A server function is its handler here: what it returns is what reaches the browser.
vi.mock("@tanstack/react-start", () => {
  const chain = { validator: () => chain, handler: (fn: unknown) => fn };
  return { createServerFn: () => chain };
});
const guard = vi.fn();
vi.mock("../lib/guarded", () => ({ guard }));
const googleMerchantPageData = vi.fn(async () => ({ accountId: "123" }));
vi.mock("@/lib/google/merchant/settings.page-data", () => ({ googleMerchantPageData }));
vi.mock("@/lib/google/merchant/config", () => ({ merchantDeps: {} }));
const merchantStatus = vi.fn(async () => null);
vi.mock("@/lib/google/merchant/status", () => ({ merchantStatus }));

const { loadGoogleMerchant } = await import("../lib/google-merchant.fns");
const load = loadGoogleMerchant as unknown as () => Promise<{ accountId: string; status: Promise<unknown> }>;

describe("Google Merchant settings loader", () => {
  it("needs settings:read before anything is read", async () => {
    guard.mockRejectedValueOnce(new Error("forbidden"));
    await expect(load()).rejects.toThrow("forbidden");
    expect(guard).toHaveBeenCalledWith({ settings: ["read"] });
    expect(googleMerchantPageData).not.toHaveBeenCalled();
  });

  it("answers the page and streams Google's status", async () => {
    const out = await load();
    expect(out.accountId).toBe("123");
    await expect(out.status).resolves.toBeNull();
  });

  it("asks Google alongside the page's own data, not after it", async () => {
    merchantStatus.mockClear();
    let release = () => {};
    googleMerchantPageData.mockImplementationOnce(() => new Promise((resolve) => (release = () => resolve({ accountId: "123" }))));
    const out = load();
    await vi.waitFor(() => expect(merchantStatus).toHaveBeenCalled());
    release();
    await out;
  });
});
