import { describe, expect, it } from "vitest";
import { parseSite, siteForPlanType } from "./brand";

describe("parseSite", () => {
  it("defaults to tiffingrab and accepts only known sites", () => {
    expect(parseSite({})).toBe("tiffingrab");
    expect(parseSite(undefined)).toBe("tiffingrab");
    expect(parseSite({ site: "healthgrab" })).toBe("healthgrab");
    expect(parseSite({ site: ["healthgrab", "x"] })).toBe("healthgrab");
    expect(parseSite({ site: "nope" })).toBe("tiffingrab");
    expect(parseSite(new URLSearchParams("site=healthgrab"))).toBe("healthgrab");
  });
  it("maps the Health template to healthgrab", () => {
    expect(siteForPlanType("healthy")).toBe("healthgrab");
    expect(siteForPlanType("tiffin")).toBe("tiffingrab");
  });
});
