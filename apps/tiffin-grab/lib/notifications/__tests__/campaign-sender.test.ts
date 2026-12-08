import { describe, expect, it } from "vitest";
import { campaignIdFromReferer, campaignSender } from "../campaign-sender";

describe("campaignSender", () => {
  it("is the brand's address for HealthGrab and nothing for the default sender", () => {
    process.env.NOTIFY_FROM_EMAIL_HEALTH = "info@health.example.test";
    expect(campaignSender("healthgrab")).toEqual({ email: "info@health.example.test", name: "HealthGrab by TiffinGrab" });
    for (const b of ["tiffingrab", null, undefined, "evil", 7]) expect(campaignSender(b)).toBeUndefined();
  });
});

describe("campaignIdFromReferer", () => {
  it("reads the campaign from the editor page, and nothing from other pages", () => {
    expect(campaignIdFromReferer("https://app.example.test/dashboard/notifications/campaigns/cmp_1?step=review")).toBe("cmp_1");
    expect(campaignIdFromReferer("https://app.example.test/dashboard/notifications/templates/order")).toBeNull();
    expect(campaignIdFromReferer(null)).toBeNull();
  });
});
