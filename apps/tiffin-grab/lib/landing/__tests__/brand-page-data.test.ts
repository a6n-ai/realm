// @vitest-db
import { describe, expect, it, vi } from "vitest";

const reviews = { value: null as unknown };
vi.mock("@/lib/landing/reviews", async (real) => ({ ...(await real<object>()), summaryOrNull: async () => reviews.value, reviewsConnected: async () => false }));

const { aboutPageData } = await import("../about.page-data");
const { contactPageData } = await import("../contact.page-data");
const { deliveryPolicyPageData } = await import("../delivery-policy.page-data");
const { homePageData } = await import("../home.page-data");
const { locationsPageData } = await import("../locations.page-data");
const { menuPageData } = await import("../menu-page.page-data");
const { friendPageData, referPageData } = await import("../refer.page-data");
const { reviewsPageData } = await import("../reviews.page-data");

const onTheWire = (data: unknown) => expect(JSON.parse(JSON.stringify(data))).toEqual(data);

describe("brand page data", () => {
  it("is plain wire data for the brand default", async () => {
    for (const data of await Promise.all([homePageData(null), aboutPageData(), contactPageData(), deliveryPolicyPageData(), locationsPageData(null), menuPageData(null), referPageData(null)])) onTheWire(data);
  });

  it("sends no catalog ids with the delivery areas", async () => {
    const data = await locationsPageData(null);
    expect(data.areas.length).toBeGreaterThan(0);
    expect(Object.keys(data.areas[0]!).sort()).toEqual(["active", "name", "postalPrefixes", "radiusKm", "slotWindow"]);
  });

  it("answers an unknown referral code with the general page, naming nobody", async () => {
    for (const code of ["ABC234", "nonsense"]) {
      const data = await friendPageData(code);
      expect(data.kind).toBe("general");
      expect(data.share).toBeNull();
      onTheWire(data);
    }
  });

  it("has no reviews page until Google has returned a review", async () => {
    reviews.value = null;
    expect(await reviewsPageData()).toBeNull();
    reviews.value = { rating: 4.9, total: 3, reviews: [], attributionUrl: "" };
    expect(await reviewsPageData()).toBeNull();
    reviews.value = { rating: 4.9, total: 3, reviews: [{ author: "A", rating: 5, text: "Good" }], attributionUrl: "" };
    onTheWire((await reviewsPageData())!);
  });
});
