import { beforeEach, describe, expect, it, vi } from "vitest";

const sendMetaEvent = vi.fn((..._a: unknown[]) => {});
vi.mock("../capi", () => ({ sendMetaEvent: (...a: unknown[]) => sendMetaEvent(...a) }));
vi.mock("@/lib/consent.server", () => ({ requestHasAnalyticsConsent: async () => true }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => null }));
vi.mock("../request-context", () => ({ liveMetaRequestContext: async () => ({}) }));
vi.mock("@foundry/commons", () => ({ isRateLimited: () => false }));
vi.mock("@/lib/runtime/platform", () => ({ requestIp: () => "1.1.1.1" }));

const { sendMetaClientEvent } = await import("../actions");
const { POST } = await import("@/app/api/meta/events/route");
const eventId = "6f1c2b0e-8f3a-4d7e-9a11-0c2d3e4f5a6b";

describe("browser Meta events carry the page's site", () => {
  beforeEach(() => sendMetaEvent.mockClear());

  it("action: uses the given site, junk or none falls back to tiffingrab", async () => {
    for (const [site, want] of [["healthgrab", "healthgrab"], ["nope", "tiffingrab"], [undefined, "tiffingrab"]] as const) {
      await sendMetaClientEvent({ eventName: "PageView", eventId, site });
      expect(sendMetaEvent.mock.calls.at(-1)![1]).toBe(want);
    }
  });

  it("beacon: same rule", async () => {
    for (const [site, want] of [["healthgrab", "healthgrab"], ["nope", "tiffingrab"], [undefined, "tiffingrab"]] as const) {
      const req = new Request("http://app/api/meta/events", {
        method: "POST",
        headers: { host: "app", origin: "http://app" },
        body: JSON.stringify({ eventName: "PageView", eventId, site }),
      });
      expect((await POST(req)).status).toBe(204);
      expect(sendMetaEvent.mock.calls.at(-1)![1]).toBe(want);
    }
  });
});
