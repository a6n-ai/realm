import { describe, expect, it } from "vitest";
import type { ClientCatalogSnapshot } from "@/lib/catalog/types";
import { mealNote, newOrderHref, quoteCodes, quoteCoins, quoteLinkQuery, quoteQuery, selectionsFromQuote } from "@/lib/wizard/selections";

const catalog = {
  plans: [{ publicId: "pln_veg", key: "veg", name: "Veg", description: "", planType: "tiffin", offeredSlots: ["lunch"], allowedStartDays: ["mon"] }],
  mealSizes: [
    {
      publicId: "msz_small", key: "small", name: "Small", description: null, planKey: "veg", tier: "basic", components: [], items: [],
      kcalMin: 0, kcalMax: 0, proteinG: null, carbsG: null, fatG: null, basePrice: 9, discountType: "none", discountValue: 0,
      trial: false, custom: false, priceable: true, servesWeekends: false,
    },
  ],
  frequencies: [{ key: "mwf", name: "MWF", weekdays: ["mon", "wed", "fri"] }],
  durations: [{ weeks: 1 }, { weeks: 4 }],
  zones: [],
} as unknown as ClientCatalogSnapshot;

describe("selectionsFromQuote", () => {
  it("carries every quoted pick the catalog still offers", () => {
    const s = selectionsFromQuote(catalog, { p: "veg", m: "msz_small", f: "mwf", d: "135", w: "4" })!;
    expect(s).toMatchObject({ planKey: "veg", mealSizeId: "msz_small", frequencyKey: "mwf", eatingDays: ["mon", "wed", "fri"], durationWeeks: 4 });
  });

  it("drops what no longer exists and ignores junk days", () => {
    const s = selectionsFromQuote(catalog, { p: "veg", m: "msz_gone", f: "nope", d: "19x" })!;
    expect(s).toMatchObject({ mealSizeId: "", frequencyKey: "", eatingDays: ["mon"] });
  });

  it("is null without a plan", () => {
    expect(selectionsFromQuote(catalog, { m: "msz_small" })).toBeNull();
  });
});

describe("quoteLinkQuery", () => {
  it("leaves out defaults and round-trips", () => {
    const base = { planKey: "veg", mealSizeId: "msz_small", frequencyKey: "mwf", durationWeeks: 1, codes: [] as string[] };
    expect(quoteLinkQuery({ ...base, eatingDays: ["mon", "tue", "wed", "thu", "fri"] })).toBe("p=veg&m=msz_small&f=mwf");
    const q = quoteLinkQuery({ ...base, eatingDays: ["fri", "mon", "wed"], durationWeeks: 4, codes: ["EXTRA5", "TG-AB12"] });
    expect(q).toBe("p=veg&m=msz_small&f=mwf&d=135&w=4&c=EXTRA5,TG-AB12");
    const params = Object.fromEntries(new URLSearchParams(q));
    expect(selectionsFromQuote(catalog, params)).toMatchObject({ eatingDays: ["mon", "wed", "fri"], durationWeeks: 4 });
    expect(quoteCodes(params)).toEqual(["EXTRA5", "TG-AB12"]);
  });
});

describe("quote codes and forwarding", () => {
  it("keeps code-shaped values only, deduped and capped", () => {
    expect(quoteCodes({ c: "extra5, TG-AB12,<script>,EXTRA5" })).toEqual(["EXTRA5", "TG-AB12"]);
  });

  it("forwards quote params alone", () => {
    expect(quoteQuery(new URLSearchParams("p=veg&error=x&c=A1"))).toBe("?p=veg&c=A1");
    expect(quoteQuery({})).toBe("");
  });
});

describe("quote coins (k)", () => {
  it("round-trips through the link and survives quoteQuery forwarding", () => {
    const q = quoteLinkQuery({ planKey: "veg", mealSizeId: "msz_small", frequencyKey: "mwf", eatingDays: ["mon"], durationWeeks: 1, codes: [], coins: 40 });
    const params = Object.fromEntries(new URLSearchParams(q));
    expect(quoteCoins(params)).toBe(40);
    expect(quoteQuery(new URLSearchParams(q))).toContain("k=40");
  });

  it("leaves k out at 0 and ignores junk", () => {
    expect(quoteLinkQuery({ planKey: "veg", mealSizeId: "m", frequencyKey: "f", eatingDays: [], durationWeeks: 1, codes: [], coins: 0 })).not.toContain("k=");
    expect(quoteCoins({ k: "-3" })).toBe(0);
    expect(quoteCoins({ k: "2.5" })).toBe(0);
    expect(quoteCoins({})).toBe(0);
  });
});

describe("Indian quote links (pinned before the Health form)", () => {
  it("pins the Indian quote link", () => {
    expect(
      quoteLinkQuery({ planKey: "veg", mealSizeId: "msz_a", frequencyKey: "mwf", eatingDays: ["mon", "wed", "fri"], durationWeeks: 4, addonSelections: [{ key: "raita", qty: 2 }], codes: ["SAVE5"], coins: 10 }),
    ).toBe("p=veg&m=msz_a&f=mwf&d=135&w=4&a=raita:2&c=SAVE5&k=10");
  });

  it("pins the Indian picks from a link", () => {
    const s = selectionsFromQuote(catalog, { p: "veg", m: "msz_small", f: "mwf", d: "135", w: "4" });
    expect(s).toStrictEqual({
      planKey: "veg",
      mealSizeId: "msz_small",
      frequencyKey: "mwf",
      eatingDays: ["mon", "wed", "fri"],
      persons: 1,
      mealSlots: ["lunch"],
      includeSaturday: false,
      includeSunday: false,
      durationWeeks: 4,
      startDate: "",
      addonSelections: [],
    });
    expect(s).not.toHaveProperty("unitsPerDelivery");
    expect(s).not.toHaveProperty("dishPicks");
  });

  it("pins quoteQuery and newOrderHref", () => {
    expect(newOrderHref({ p: "veg", w: "4", x: "1" } as never)).toBe("/me/renew?full=1&p=veg&w=4");
  });

  it("pins the Indian meal note", () => {
    expect(mealNote(catalog, { mealSizeId: "msz_small" })).toBe("Small · $9.00/tiffin");
  });
});

describe("meal links", () => {
  const healthCatalog = {
    foodCategories: [{ key: "healthy", template: "healthy", minUnitsPerWeek: null, maxUnitsPerWeek: null, baseDeliveryCharge: null }],
    plans: [{ publicId: "pln_fx", key: "fx", name: "Fx", description: "", planType: "healthy", foodCategory: "healthy", offeredSlots: ["lunch"], allowedStartDays: [] }],
    mealSizes: [
      {
        publicId: "msz_fx", key: "fx", name: "Fx Regular", description: null, planKey: "fx", tier: "medium", components: [], items: [],
        kcalMin: 0, kcalMax: 0, proteinG: null, carbsG: null, fatG: null, basePrice: 10, discountType: "none", discountValue: 0,
        trial: false, custom: false, priceable: true, servesWeekends: true,
      },
    ],
    frequencies: [{ publicId: "f_sw", key: "sun_wed", name: "Sun and Wed", daysPerWeek: 2, weekdays: ["sun", "wed"], foodCategory: "healthy" }],
    durations: [{ weeks: 1 }, { weeks: 4 }],
    zones: [],
  } as unknown as ClientCatalogSnapshot;
  const health = { planKey: "fx", mealSizeId: "msz_fx", frequencyKey: "sun_wed", eatingDays: [], durationWeeks: 4, codes: [] as string[] };
  const link = { p: "fx", m: "msz_fx", f: "sun_wed" };

  it("quoteLinkQuery ends with the split", () => {
    expect(quoteLinkQuery({ ...health, unitsPerDelivery: [3, 4] })).toMatch(/&u=3,4$/);
    expect(quoteLinkQuery(health)).not.toContain("u=");
  });

  it("selectionsFromQuote carries the split of a meal plan", () => {
    expect(selectionsFromQuote(healthCatalog, { ...link, u: "3,4" })).toMatchObject({ unitsPerDelivery: [3, 4], eatingDays: [] });
  });

  it("ignores u on a days plan", () => {
    const indianLink = { p: "veg", m: "msz_small", f: "mwf", d: "135", w: "4" };
    expect(selectionsFromQuote(catalog, { ...indianLink, u: "3,4" })).toStrictEqual(selectionsFromQuote(catalog, indianLink));
  });

  it.each(["0,4", "3,4,5", "x"])("drops a malformed split %s", (u) => {
    expect(selectionsFromQuote(healthCatalog, { ...link, u })).not.toHaveProperty("unitsPerDelivery");
  });

  it("newOrderHref keeps u", () => {
    expect(newOrderHref({ p: "fx", u: "3,4" })).toContain("u=3%2C4");
  });

  it("mealNote ends /meal for a meal plan", () => {
    expect(mealNote(healthCatalog, { mealSizeId: "msz_fx" })).toBe("Fx Regular · $10.00/meal");
  });
});
