import { describe, expect, it } from "vitest";
import { breadcrumbJsonLd, businessJsonLd, jsonLdScript, menuJsonLd, pricingJsonLd } from "./business-jsonld";

const zone = (name: string, active = true) => ({ publicId: name, name, radiusKm: null, postalPrefixes: [], slotWindow: null, active }) as never;

describe("businessJsonLd", () => {
  it("serves only active zones, on the given origin", () => {
    const g = businessJsonLd({ zones: [zone("Vaughan"), zone("Brampton"), zone("Closed", false)], plans: [], mealSizes: [] } as never, "https://tiffingrab.ca", { currency: "CAD" });
    const biz = g["@graph"][0] as { url: string; areaServed: { name: string }[] };
    expect(biz.url).toBe("https://tiffingrab.ca/");
    expect(biz.areaServed.map((a) => a.name)).toEqual(["Greater Toronto Area", "Brampton", "Vaughan"]);
  });
});

describe("rating, breadcrumbs, menu", () => {
  const cat = { zones: [zone("Durham Region")], plans: [], mealSizes: [] } as never;
  it("adds the rating only when reviews are connected", () => {
    const biz = (r: never) => businessJsonLd(cat, "https://x.ca", { currency: "CAD", rating: r })["@graph"][0] as Record<string, unknown>;
    expect(biz(null as never).aggregateRating).toBeUndefined();
    const b = biz({ rating: 4.8, total: 20, url: "https://maps.google.com/?cid=1" } as never);
    expect(b.aggregateRating).toMatchObject({ ratingValue: 4.8, reviewCount: 20 });
    expect(b.sameAs).toEqual(["https://maps.google.com/?cid=1"]);
    expect((b.areaServed as { "@type": string }[])[1]!["@type"]).toBe("AdministrativeArea");
  });
  it("builds breadcrumbs and omits an empty menu", () => {
    expect(breadcrumbJsonLd("https://x.ca", "Menu", "/menu").itemListElement[1]!.item).toBe("https://x.ca/menu");
    expect(menuJsonLd([], "https://x.ca")).toBeNull();
    expect(menuJsonLd([{ label: "Mon", dishes: { Sabzi: ["Aloo"] } }], "https://x.ca")?.hasMenuSection[0]!.hasMenuItem).toEqual([{ "@type": "MenuItem", name: "Aloo" }]);
  });
});

describe("jsonLdScript", () => {
  it("cannot close the script tag", () => {
    expect(jsonLdScript({ a: "</script><b>" })).not.toContain("</script");
  });
});

describe("contact details", () => {
  it("gives the business an email and a customer service contact point a shopper can reach", () => {
    const biz = businessJsonLd({ zones: [], plans: [], mealSizes: [] } as never, "https://tiffingrab.ca", { currency: "CAD" })["@graph"][0] as Record<string, unknown>;
    expect(biz.email).toBe("info@tiffingrab.ca");
    expect(biz.address).toEqual({ "@type": "PostalAddress", streetAddress: "130 Westmore Drive", addressLocality: "Toronto", addressRegion: "ON", postalCode: "M9V 5E2", addressCountry: "CA" });
    expect(biz.contactPoint).toEqual({ "@type": "ContactPoint", contactType: "customer service", telephone: "+16472449813", email: "info@tiffingrab.ca", areaServed: "CA", availableLanguage: "English" });
  });
});

describe("pricingJsonLd", () => {
  const size = { publicId: "m1", key: "item5_regular_veg", name: "5 Item Thali", planKey: "veg", basePrice: 12, discountType: "none", discountValue: 0, trial: false, custom: false, priceable: true, components: [], kcalMin: 1, kcalMax: 2, servesWeekends: false };
  const catalog = { plans: [{ key: "veg", name: "Veg", description: null, planType: "tiffin" }], mealSizes: [size], zones: [], deliveryCharges: { baseCharge: 2.5, deliveryStrategies: [] } } as never;
  const offer = () => (pricingJsonLd(catalog, "https://tiffingrab.ca", "CAD")!.itemListElement as Record<string, unknown>[])[0]!;

  it("says food is not returnable, and where the policy is, as the Merchant Center return policy does", () => {
    expect(offer().hasMerchantReturnPolicy).toEqual({
      "@type": "MerchantReturnPolicy",
      applicableCountry: "CA",
      returnPolicyCategory: "https://schema.org/MerchantReturnNotPermitted",
      url: "https://tiffingrab.ca/refund-policy",
    });
  });

  it("sends each offer to the page of that size", () => {
    expect(offer().url).toBe("https://tiffingrab.ca/pricing/item5_regular_veg");
  });

  it("states what delivery costs and how long it takes, for Canada", () => {
    expect(offer().shippingDetails).toEqual({
      "@type": "OfferShippingDetails",
      shippingRate: { "@type": "MonetaryAmount", value: "2.50", currency: "CAD" },
      shippingDestination: { "@type": "DefinedRegion", addressCountry: "CA" },
      deliveryTime: {
        "@type": "ShippingDeliveryTime",
        handlingTime: { "@type": "QuantitativeValue", minValue: 0, maxValue: 0, unitCode: "DAY" },
        transitTime: { "@type": "QuantitativeValue", minValue: 1, maxValue: 1, unitCode: "DAY" },
      },
    });
  });
});
