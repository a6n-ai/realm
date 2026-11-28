import { describe, expect, it, vi } from "vitest";

const ids: Record<string, { ga: string | null; pixel: string | null }> = {
  tiffingrab: { ga: "G-MAIN000001", pixel: "111" },
  healthgrab: { ga: "G-HEALTH0001", pixel: "222" },
};
vi.mock("@foundry/google-analytics", () => ({ gaScript: (id: string | null) => `ga:${id};` }));
vi.mock("@/lib/meta/pixel-bootstrap", () => ({ metaPixelBootstrap: (id: string | null) => `px:${id}` }));
vi.mock("@/lib/services/google-analytics/config", () => ({
  forSite: (site: string) => ({
    getConfig: async () => ({ installed: true, site }),
    effectiveMeasurementId: (c: { site: string }) => ids[c.site]!.ga,
    legacyMeasurementId: () => null,
  }),
}));
vi.mock("@/lib/services/meta-pixel/config", () => ({
  forSite: (site: string) => ({ getConfig: async () => ({ installed: true, pixelId: ids[site]!.pixel }) }),
}));

const { GET } = await import("./route");
const body = async (qs: string) => (await GET(new Request(`https://x.test/api/analytics${qs}`))).text();

describe("/api/analytics", () => {
  it("defaults to the main site", async () => {
    expect(await body("")).toBe("ga:G-MAIN000001;px:111");
    expect(await body("?site=bogus")).toBe("ga:G-MAIN000001;px:111");
  });
  it("serves the HealthGrab tags for ?site=healthgrab", async () => {
    expect(await body("?site=healthgrab")).toBe("ga:G-HEALTH0001;px:222");
  });
});
