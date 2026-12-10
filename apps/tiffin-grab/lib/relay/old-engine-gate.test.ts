import { afterEach, describe, expect, it, vi } from "vitest";

let mode: string | undefined;
let outsideWorker = false;
vi.mock("@/lib/runtime/cf-env", () => ({
  cfEnv: () => {
    if (outsideWorker) throw new Error("getCloudflareContext called outside a Worker");
    return { CAMPAIGNS_ON_RELAY: mode };
  },
}));
const brandOf = vi.fn();
vi.mock("./campaign-brand", () => ({ campaignBrand: (id: string) => brandOf(id) }));

const { assertCampaignOldEngineOpen, assertOldEngineOpen, OldEngineClosedError } = await import("./old-engine-gate");

afterEach(() => {
  mode = undefined;
  outsideWorker = false;
  brandOf.mockReset();
});

describe("assertOldEngineOpen", () => {
  it("lets every brand through when the flag is off or unset", () => {
    for (const m of [undefined, "off", "bogus"]) {
      mode = m;
      expect(() => assertOldEngineOpen(null)).not.toThrow();
      expect(() => assertOldEngineOpen("healthgrab")).not.toThrow();
    }
  });

  it("closes only HealthGrab when the flag is health; a null brand is TiffinGrab", () => {
    mode = "health";
    expect(() => assertOldEngineOpen("healthgrab")).toThrow(OldEngineClosedError);
    expect(() => assertOldEngineOpen(null)).not.toThrow();
    expect(() => assertOldEngineOpen("tiffingrab")).not.toThrow();
  });

  it("does not send the operator back to the page they are already on", () => {
    mode = "all";
    expect(() => assertOldEngineOpen(null)).toThrow(/Campaigns for this brand now go through Relay\. If the Relay screens do not show, ask an admin to finish the setup\./);
    expect(() => assertOldEngineOpen(null)).not.toThrow(/Open the Campaigns page/);
  });

  it("closes both brands when the flag is all", () => {
    mode = "all";
    expect(() => assertOldEngineOpen(null)).toThrow(OldEngineClosedError);
    expect(() => assertOldEngineOpen("healthgrab")).toThrow(OldEngineClosedError);
  });

  it("answers 409 with plain operator copy", () => {
    mode = "all";
    const err = (() => {
      try {
        assertOldEngineOpen(null);
      } catch (e) {
        return e as InstanceType<typeof OldEngineClosedError>;
      }
    })()!;
    expect(err.status).toBe(409);
    expect(err.message).toMatch(/Relay/);
    expect(err.message).not.toMatch(/SMTP|outbox|Durable/i);
  });

  it("stays open outside a Worker, where there is no flag to read", () => {
    outsideWorker = true;
    expect(() => assertOldEngineOpen("healthgrab")).not.toThrow();
  });
});

describe("assertCampaignOldEngineOpen", () => {
  it("judges a campaign by the brand it holds now", async () => {
    mode = "health";
    brandOf.mockResolvedValue({ brand: "healthgrab" });
    await expect(assertCampaignOldEngineOpen("c1")).rejects.toBeInstanceOf(OldEngineClosedError);
    brandOf.mockResolvedValue({ brand: null });
    await expect(assertCampaignOldEngineOpen("c1")).resolves.toBeUndefined();
  });

  it("leaves a missing campaign to the engine's own not-found answer", async () => {
    mode = "all";
    brandOf.mockResolvedValue(null);
    await expect(assertCampaignOldEngineOpen("gone")).resolves.toBeUndefined();
  });

  it("does not read the campaign when the flag is off", async () => {
    await assertCampaignOldEngineOpen("c1");
    expect(brandOf).not.toHaveBeenCalled();
  });
});
