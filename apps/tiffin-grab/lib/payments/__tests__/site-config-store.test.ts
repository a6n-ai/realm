import { describe, expect, it } from "vitest";
import type { IntegrationsConfig, IntegrationsConfigStore } from "@foundry/clover";
import { siteConfigStore } from "../site-config-store";

function memory(initial: Record<string, unknown>) {
  let cfg = initial;
  const store: IntegrationsConfigStore = {
    get: async () => cfg as IntegrationsConfig,
    set: async (next) => {
      cfg = next as Record<string, unknown>;
    },
  };
  return { store, read: () => cfg };
}

describe("siteConfigStore", () => {
  it("returns the store unchanged for tiffingrab", () => {
    const { store } = memory({});
    expect(siteConfigStore(store, "tiffingrab")).toBe(store);
  });

  it("reads and writes only sites.healthgrab and leaves the top-level keys alone", async () => {
    const m = memory({ metaPixel: { installed: true, pixelId: "111" }, clover: { x: 1 } });
    const health = siteConfigStore(m.store, "healthgrab");
    expect(await health.get()).toEqual({ metaPixel: { installed: true } });
    await health.set({ metaPixel: { installed: true, pixelId: "222" } } as unknown as IntegrationsConfig);
    expect(m.read()).toEqual({
      metaPixel: { installed: true, pixelId: "111" },
      clover: { x: 1 },
      sites: { healthgrab: { metaPixel: { pixelId: "222" } } },
    });
  });

  it("copies installed into the HealthGrab view and never writes it", async () => {
    const m = memory({ metaPixel: { installed: false, pixelId: "111" }, sites: { healthgrab: { metaPixel: { pixelId: "222" } } } });
    const health = siteConfigStore(m.store, "healthgrab");
    expect(await health.get()).toEqual({ metaPixel: { pixelId: "222", installed: false } });
    await health.set({ metaPixel: { installed: true, pixelId: "333" } } as unknown as IntegrationsConfig);
    const root = m.read() as { metaPixel: { installed: boolean }; sites: { healthgrab: { metaPixel: Record<string, unknown> } } };
    expect(root.metaPixel.installed).toBe(false);
    expect(root.sites.healthgrab.metaPixel).toEqual({ pixelId: "333" });
  });
});
