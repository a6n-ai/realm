// @vitest-db
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/landing/faqs.service", async (real) => ({
  ...(await real<typeof import("@/lib/landing/faqs.service")>()),
  listPublicFaqs: vi.fn(async () => []),
}));

import { faqPageData } from "../faq.page-data";
import { publicShellData } from "../public-shell.page-data";

describe("publicShellData", () => {
  it("is plain wire data for each site", async () => {
    for (const site of ["tiffin", "health"] as const) {
      const data = await publicShellData(site);
      expect(JSON.parse(JSON.stringify(data))).toEqual(data);
      expect(data.site).toBe(site);
      expect(Object.keys(data.chrome).sort()).toEqual(["bar", "dock", "faq", "healthHref", "pillLabel", "refer", "referLine", "whatsapp"]);
    }
  });

  it("offers no referral on HealthGrab", async () => {
    const { chrome } = await publicShellData("health");
    expect(chrome).toMatchObject({ refer: false, referLine: null, pillLabel: null });
  });
});

describe("faqPageData", () => {
  it("lists the built questions on the brand site when none are saved", async () => {
    expect((await faqPageData("tiffin", null))?.groups.length).toBeGreaterThan(0);
  });

  it("is no page on HealthGrab until a question is saved", async () => {
    expect(await faqPageData("health", null)).toBeNull();
  });
});
