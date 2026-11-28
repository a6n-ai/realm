import { beforeEach, describe, expect, it, vi } from "vitest";

const postMetaEvent = vi.fn(async (..._a: unknown[]) => ({ ok: true as const, eventsReceived: 1 }));
vi.mock("@foundry/meta-pixel", () => ({ postMetaEvent: (...a: unknown[]) => postMetaEvent(...a) }));
vi.mock("@foundry/cloud/background", () => ({ runInBackground: (fn: () => Promise<void>) => void fn() }));
const connections: Record<string, { pixelId: string } | null> = { tiffingrab: { pixelId: "main" }, healthgrab: { pixelId: "health" } };
vi.mock("@/lib/services/meta-pixel/config", () => ({ forSite: (site: string) => ({ connection: async () => connections[site] }) }));

const { sendMetaEventAwait } = await import("../capi");
const args = { eventName: "Purchase", eventId: "e1", userData: {} } as never;

describe("sendMetaEventAwait", () => {
  beforeEach(() => postMetaEvent.mockClear());

  it("uses the HealthGrab Pixel for a Health order", async () => {
    await sendMetaEventAwait(args, "healthgrab");
    expect(postMetaEvent.mock.calls[0]![0]).toEqual({ pixelId: "health" });
  });

  it("hands a site with no Pixel a null connection, which sends nothing", async () => {
    connections.healthgrab = null;
    await sendMetaEventAwait(args, "healthgrab");
    expect(postMetaEvent.mock.calls[0]![0]).toBeNull();
    connections.healthgrab = { pixelId: "health" };
  });
});
