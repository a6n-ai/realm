import { describe, expect, it } from "vitest";
import { brandOfSite, campaignsOnRelay, siteOfBrand } from "./embed-flag";

describe("campaignsOnRelay", () => {
  const cases: [string | undefined, boolean, boolean][] = [
    ["off", false, false],
    ["health", false, true],
    ["all", true, true],
    [undefined, false, false],
    ["", false, false],
    ["bogus", false, false],
    [" Health ", false, true],
    ["ALL", true, true],
    [" Off ", false, false],
  ];
  it.each(cases)("mode %j: tiffin %s, health %s", (mode, tiffin, health) => {
    expect(campaignsOnRelay(mode, "tiffin")).toBe(tiffin);
    expect(campaignsOnRelay(mode, "health")).toBe(health);
  });
});

describe("brand vocabulary", () => {
  it("maps the site param to the embed brand and back", () => {
    expect(brandOfSite("healthgrab")).toBe("health");
    expect(brandOfSite("tiffingrab")).toBe("tiffin");
    expect(brandOfSite(null)).toBe("tiffin");
    expect(brandOfSite(undefined)).toBe("tiffin");
    expect(brandOfSite("acme")).toBe("tiffin");
    expect(siteOfBrand("health")).toBe("healthgrab");
    expect(siteOfBrand("tiffin")).toBe("tiffingrab");
  });
});
