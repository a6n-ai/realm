import { describe, expect, it } from "vitest";
import { businessInfoBody, cleanStore, mergeSection, resolveStore, returnPolicyBody, SECTION_KEYS, shippingBody, storeDefaults } from "../merchant/store-settings";

const origin = "https://tiffingrab.ca";
const defaults = storeDefaults({ origin, email: "info@tiffingrab.ca", deliveryPrice: 0, cutoffHour: 23, timezone: "America/Toronto" });

describe("resolveStore", () => {
  it("falls back to the default for anything left blank", () => {
    const v = resolveStore({ returnUri: "https://tiffingrab.ca/policy", serviceEmail: "" }, defaults);
    expect(v.returnUri).toBe("https://tiffingrab.ca/policy");
    expect(v.serviceEmail).toBe("info@tiffingrab.ca");
    expect(v.homepageUri).toBe("https://tiffingrab.ca");
    expect(v.returnType).toBe("NO_RETURNS");
  });
});

describe("cleanStore", () => {
  it("keeps what was filled in, trimmed, and drops blanks", () => {
    expect(cleanStore({ locality: " Toronto ", administrativeArea: "ON", postalCode: "m5v 2t6", serviceEmail: "" }, origin)).toEqual({
      locality: "Toronto",
      administrativeArea: "ON",
      postalCode: "M5V 2T6",
    });
  });

  it.each([
    ["a website on another domain", { homepageUri: "https://example.com" }, /website/i],
    ["a return policy page on another domain", { returnUri: "https://example.com/r" }, /return policy/i],
    ["a customer service page that is not https", { serviceUri: "http://tiffingrab.ca/contact" }, /customer service/i],
    ["a bad email", { serviceEmail: "nope" }, /email/i],
    ["a postal code that is not Canadian", { postalCode: "90210" }, /postal/i],
    ["a province that is not two letters", { administrativeArea: "Ontario" }, /province/i],
    ["a return type Google does not know", { returnType: "ANYTIME" }, /return/i],
    ["a number of return days that is not a whole number", { returnType: "NUMBER_OF_DAYS_AFTER_DELIVERY", returnDays: "1.5" }, /days/i],
    ["return days left empty for a timed return", { returnType: "NUMBER_OF_DAYS_AFTER_DELIVERY" }, /days/i],
    ["a negative delivery price", { shippingPrice: "-1" }, /price/i],
    ["transit days that are not numbers", { transitMaxDays: "soon" }, /transit/i],
    ["a minimum above the maximum", { transitMinDays: "3", transitMaxDays: "1" }, /transit/i],
  ])("refuses %s", (_name, input, message) => {
    expect(() => cleanStore(input, origin)).toThrow(message);
  });
});

describe("returnPolicyBody", () => {
  it("says no returns for perishable food, with no methods or conditions", () => {
    expect(returnPolicyBody(resolveStore({}, defaults))).toEqual({
      countries: ["CA"],
      returnPolicyUri: "https://tiffingrab.ca/refund-policy",
      policy: { type: "NO_RETURNS" },
    });
  });

  it("names the days, the return method and the condition for a timed return", () => {
    const v = resolveStore({ returnType: "NUMBER_OF_DAYS_AFTER_DELIVERY", returnDays: "7" }, defaults);
    expect(returnPolicyBody(v)).toEqual({
      countries: ["CA"],
      returnPolicyUri: "https://tiffingrab.ca/refund-policy",
      policy: { type: "NUMBER_OF_DAYS_AFTER_DELIVERY", days: "7" },
      returnMethods: ["BY_MAIL"],
      itemConditions: ["NEW"],
    });
  });
});

describe("businessInfoBody", () => {
  it("sends the address and customer service, and masks only what it sends", () => {
    const v = resolveStore({ addressLines: "1 King St W", locality: "Toronto", administrativeArea: "ON", postalCode: "M5H 1A1" }, defaults);
    expect(businessInfoBody(v)).toEqual({
      body: {
        address: { regionCode: "CA", addressLines: ["1 King St W"], locality: "Toronto", administrativeArea: "ON", postalCode: "M5H 1A1" },
        customerService: { uri: "https://tiffingrab.ca/contact", email: "info@tiffingrab.ca" },
      },
      mask: "address,customerService",
    });
  });

  it("leaves the address alone while none is set", () => {
    expect(businessInfoBody(resolveStore({}, defaults)).mask).toBe("customerService");
  });
});

describe("address from the organisation", () => {
  const base = { origin, email: "info@tiffingrab.ca", deliveryPrice: 0, cutoffHour: 23, timezone: "America/Toronto" };
  const parts = (address: string | null) => {
    const { addressLines, locality, administrativeArea, postalCode } = storeDefaults({ ...base, address });
    return [addressLines, locality, administrativeArea, postalCode];
  };

  it.each([
    ["130 Westmore Drive, Etobicoke, Toronto, ON M9V 5E2, Canada", ["130 Westmore Drive, Etobicoke", "Toronto", "ON", "M9V 5E2"]],
    ["130 Westmore Dr, Etobicoke, ON M9V 5E2", ["130 Westmore Dr", "Etobicoke", "ON", "M9V 5E2"]],
    ["  1 King St W, Toronto, on m5h1a1, canada ", ["1 King St W", "Toronto", "ON", "M5H 1A1"]],
    ["130 Westmore Drive, Etobicoke, Ontario M9V 5E2, Canada", ["130 Westmore Drive", "Etobicoke", "ON", "M9V 5E2"]],
    ["1 Main St, Charlottetown, Prince Edward Island C1A 1A1", ["1 Main St", "Charlottetown", "PE", "C1A 1A1"]],
  ])("splits %s into the four fields", (address, expected) => {
    expect(parts(address)).toEqual(expected);
  });

  it.each([null, "", "130 Westmore Drive", "130 Westmore Drive, Toronto, Ontari M9V 5E2", "1 Main St, Buffalo, NY 14201, USA"])(
    "leaves them blank when %s cannot be split",
    (address) => {
      expect(parts(address)).toEqual(["", "", "", ""]);
    },
  );

  it("is sent with the business info, and a typed value still wins", () => {
    const withAddress = storeDefaults({ ...base, address: "130 Westmore Drive, Toronto, ON M9V 5E2, Canada" });
    expect(businessInfoBody(resolveStore({ locality: "Etobicoke" }, withAddress)).body.address).toEqual({
      regionCode: "CA", addressLines: ["130 Westmore Drive"], locality: "Etobicoke", administrativeArea: "ON", postalCode: "M9V 5E2",
    });
  });
});

describe("shippingBody", () => {
  it("is one flat-rate delivery service for Canada, carrying the etag", () => {
    const v = resolveStore({ shippingPrice: "2.5", transitMaxDays: "1" }, defaults);
    expect(shippingBody(v, { currency: "CAD", etag: "abc", cutoffHour: 23, timezone: "America/Toronto" })).toEqual({
      etag: "abc",
      services: [
        {
          serviceName: "Standard delivery",
          active: true,
          deliveryCountries: ["CA"],
          currencyCode: "CAD",
          shipmentType: "DELIVERY",
          deliveryTime: { minHandlingDays: 0, maxHandlingDays: 0, minTransitDays: 1, maxTransitDays: 1, cutoffTime: { hour: 23, minute: 0, timeZone: "America/Toronto" } },
          rateGroups: [{ applicableShippingLabels: [], singleValue: { flatRate: { amountMicros: "2500000", currencyCode: "CAD" } } }],
        },
      ],
    });
  });
});

describe("mergeSection", () => {
  it("changes only the section it is given, leaving what other sections saved", () => {
    const existing = { returnType: "NO_RETURNS" as const, serviceEmail: "a@b.ca", shippingPrice: "2" };
    const next = mergeSection(existing, "businessInfo", { serviceEmail: "new@b.ca", locality: "Toronto", shippingPrice: "99" }, origin);
    expect(next).toEqual({ returnType: "NO_RETURNS", shippingPrice: "2", serviceEmail: "new@b.ca", locality: "Toronto" });
  });

  it("clears a field of the section when it is left blank", () => {
    expect(mergeSection({ serviceEmail: "a@b.ca", locality: "Toronto" }, "businessInfo", { serviceEmail: "", locality: "Toronto" }, origin)).toEqual({ locality: "Toronto" });
  });

  it("refuses a bad value in the section, saving nothing", () => {
    expect(() => mergeSection({}, "businessInfo", { postalCode: "90210" }, origin)).toThrow(/postal/i);
  });

  it("knows which fields belong to each section", () => {
    expect(SECTION_KEYS.website).toEqual(["homepageUri"]);
    expect(SECTION_KEYS.returnPolicy).toEqual(["returnType", "returnDays", "returnUri"]);
  });
});
