import { describe, expect, it, vi } from "vitest";

let consent = true;
const jar = new Map<string, string>();
vi.mock("@/lib/web/headers", () => ({
  headers: async () => new Headers({ "user-agent": "ua" }),
  cookies: async () => ({ get: (n: string) => (jar.has(n) ? { value: jar.get(n)! } : undefined) }),
}));
vi.mock("@/lib/consent.server", () => ({ requestHasAnalyticsConsent: async () => consent }));

const { captureMetaAttribution } = await import("../request-context");

describe("captureMetaAttribution utm", () => {
  it("stores the five utm keys from tg_utm", async () => {
    jar.set("tg_utm", JSON.stringify({ source: "fb", medium: "cpc", campaign: "c", content: "ad", term: "t" }));
    expect((await captureMetaAttribution()).utm).toEqual({ source: "fb", medium: "cpc", campaign: "c", content: "ad", term: "t" });
  });
  it("stores nothing without consent", async () => {
    consent = false;
    expect(await captureMetaAttribution()).toEqual({ consent: false });
    consent = true;
  });
  it("omits utm when the cookie is absent", async () => {
    jar.clear();
    expect((await captureMetaAttribution()).utm).toBeUndefined();
  });
});
