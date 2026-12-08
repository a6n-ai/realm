// @vitest-db
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/landing/reviews", () => ({ summaryOrNull: async () => ({ rating: 4.8, total: 12 }) }));

const { quoteModeHref, referralShare, subscribePageData } = await import("../subscribe.page-data");
const request = { orgId: null, modeCookie: undefined, refCookie: undefined };

describe("subscribePageData", () => {
  it("sends the builder as plain wire data", async () => {
    const data = await subscribePageData({}, request);
    if (data.kind !== "builder") throw new Error(data.kind);
    expect(JSON.parse(JSON.stringify(data))).toEqual(data);
    expect(data.wizard.origin).toBe("subscribe");
    expect(data.wizard.trust).toMatchObject({ rating: 4.8, reviews: 12 });
    expect(Object.keys(data.wizard)).not.toContain("today");
    expect(data.wizard.quote).toBeNull();
  });

  it("gives the builder its mode switch, and keeps it on the Indian plans for a Health template", async () => {
    const data = await subscribePageData({}, request);
    if (data.kind !== "builder") throw new Error(data.kind);
    expect(data.wizard.initialPlanType).toBe("tiffin");
    expect(Array.isArray(data.wizard.modes)).toBe(true);
  });

  it("redirects no link that quotes no plan", async () => {
    expect(await quoteModeHref({}, null, undefined)).toBeNull();
    expect(await quoteModeHref({ p: "no-such-plan" }, null, "healthy")).toBeNull();
  });

  it("takes ?ref= over the cookie, and names no gift for a code nobody has", async () => {
    const data = await subscribePageData({ ref: "abc234" }, { ...request, refCookie: "ZZZ999" });
    if (data.kind !== "builder") throw new Error(data.kind);
    expect(data.wizard.signIn.referralCode).toBe("ABC234");
    expect(data.gift).toBeNull();
    const kept = await subscribePageData({}, { ...request, refCookie: "ZZZ999" });
    expect(kept.kind === "builder" && kept.wizard.signIn.referralCode).toBe("ZZZ999");
  });
});

describe("referralShare", () => {
  it("changes no link preview without a real code", async () => {
    expect(await referralShare(undefined)).toBeNull();
    expect(await referralShare("not-a-code")).toBeNull();
    expect(await referralShare("ABC234")).toBeNull();
  });
});
