import { describe, expect, it } from "vitest";
import { NO_DROP_OFF } from "@/lib/catalog/drop-off";
import type { OrderFormValues } from "../order-schema";
import type { PricingResult } from "@/lib/pricing";
import { quoteLinkQuery } from "@/lib/wizard/selections";
import { buildOrderInput, estimateCopyText, eligibleAddonsFor, estimateLink, firstWeekdayOnOrAfter, fitSplit, missingFields, moveMeal, orderingFlipDrops, previewKey, renewalStartDay, startDayOk, trialMode, type OrderInputCtx } from "../order-draft";

const values = {
  planKey: "veg",
  mealSizeId: "std",
  frequencyKey: "weekdays",
  eatingDays: ["mon", "wed", "sat"],
  persons: 1,
  mealSlots: ["lunch"],
  includeSaturday: false,
  includeSunday: false,
  durationWeeks: 4,
  startDate: "2026-11-02",
  addonSelections: [{ key: "raita", qty: 1 }],
  email: "a@b.co",
  addressLine: "1 Main St",
  city: "Toronto",
  postalCode: "M5V 1A1",
} as OrderFormValues;

const ctx: OrderInputCtx = {
  mealSizes: [{ id: "std", name: "Standard", diet: "veg" }, { id: "trial", name: "Trial", diet: "veg", trial: true }],
  trialFrequencyKey: "trial-freq",
  trialPicks: ["tue", "thu"],
  contact: { fullName: "Asha Rao", phone: "555" },
  notes: "  buzz 12  ",
  addressTagId: null,
  dropOff: NO_DROP_OFF,
  addressPublicId: null,
  realPayments: true,
  paymentMethodId: "etransfer",
  couponCodes: ["A1"],
  repInfo: null,
  discount: 0,
};

describe("buildOrderInput", () => {
  it("coins: sends the count only when staff chose some", () => {
    expect(buildOrderInput(values, ctx)).not.toHaveProperty("coins");
    expect(buildOrderInput(values, { ...ctx, coins: 0 })).not.toHaveProperty("coins");
    expect(buildOrderInput(values, { ...ctx, coins: 40 }).coins).toBe(40);
  });

  it("weekly plan: weekend flags come from eating days", () => {
    const o = buildOrderInput(values, ctx);
    expect(o.selections.frequencyKey).toBe("weekdays");
    expect(o.selections.eatingDays).toEqual(["mon", "wed", "sat"]);
    expect(o.selections.includeSaturday).toBe(true);
    expect(o.selections.includeSunday).toBe(false);
    expect(o.selections.addonSelections).toEqual([{ key: "raita", qty: 1 }]);
    expect(o.selections).not.toHaveProperty("trialDays");
    expect(o.couponCodes).toEqual(["A1"]);
  });

  it("trial: trial frequency, picks as eating days, trialDays, no add-ons or weekends", () => {
    const o = buildOrderInput({ ...values, mealSizeId: "trial" }, ctx);
    expect(o.selections.frequencyKey).toBe("trial-freq");
    expect(o.selections.eatingDays).toEqual(["tue", "thu"]);
    expect(o.selections.trialDays).toBe(2);
    expect(o.selections.addonSelections).toEqual([]);
    expect(o.selections.includeSaturday).toBe(false);
  });

  it("repCoupon only when available and a discount is set", () => {
    const rep = { available: true, code: "REP", name: "Rep", capPct: 10, capAmount: 20 } as OrderInputCtx["repInfo"];
    expect(buildOrderInput(values, { ...ctx, repInfo: rep, discount: 5 }).repCoupon).toEqual({ code: "REP", requestedAmount: 5 });
    expect(buildOrderInput(values, { ...ctx, repInfo: rep, discount: 0 }).repCoupon).toBeUndefined();
    expect(buildOrderInput(values, { ...ctx, repInfo: null, discount: 5 }).repCoupon).toBeUndefined();
  });

  it("payment method only when real methods exist", () => {
    expect(buildOrderInput(values, ctx).paymentMethodId).toBe("etransfer");
    expect(buildOrderInput(values, { ...ctx, realPayments: false }).paymentMethodId).toBeNull();
  });

  it("delivery instructions are trimmed, null when blank", () => {
    expect(buildOrderInput(values, ctx).contact.deliveryInstructions).toBe("buzz 12");
    expect(buildOrderInput(values, { ...ctx, notes: "   " }).contact.deliveryInstructions).toBeNull();
  });
});

describe("Indian staff form pins", () => {
  it("pins the Indian weekly input exactly", () => {
    const sel = buildOrderInput(values, ctx).selections;
    expect(sel).toStrictEqual({
      mealSizeId: "std", frequencyKey: "weekdays", eatingDays: ["mon", "wed", "sat"], persons: 1, mealSlots: ["lunch"],
      includeSaturday: true, includeSunday: false, durationWeeks: 4, startDate: "2026-11-02", addonSelections: [{ key: "raita", qty: 1 }],
      addressTagId: null, deliveryTagId: NO_DROP_OFF.tagId, deliveryStrategyIds: NO_DROP_OFF.strategyIds,
    });
    expect(sel).not.toHaveProperty("unitsPerDelivery");
    expect(sel).not.toHaveProperty("dishPicks");
  });

  it("pins the Indian trial input exactly", () => {
    const sel = buildOrderInput({ ...values, mealSizeId: "trial" }, ctx).selections;
    expect(sel).toStrictEqual({
      mealSizeId: "trial", frequencyKey: "trial-freq", eatingDays: ["tue", "thu"], persons: 1, mealSlots: ["lunch"],
      includeSaturday: false, includeSunday: false, durationWeeks: 4, startDate: "2026-11-02", addonSelections: [], trialDays: 2,
      addressTagId: null, deliveryTagId: NO_DROP_OFF.tagId, deliveryStrategyIds: NO_DROP_OFF.strategyIds,
    });
    expect(sel).not.toHaveProperty("unitsPerDelivery");
    expect(sel).not.toHaveProperty("dishPicks");
  });
});

describe("estimate link and copy", () => {
  const quote = { planKey: "veg", mealSizeId: "std", frequencyKey: "weekdays", eatingDays: ["mon", "wed"], durationWeeks: 4, addonSelections: [{ key: "raita", qty: 1 }], codes: ["A1"], coins: 10 };

  it("estimateLink is the subscribe link with the quote query", () => {
    expect(estimateLink("https://x", quote)).toBe("https://x/subscribe?" + quoteLinkQuery(quote));
  });

  it("estimateCopyText keeps the Indian WhatsApp text", () => {
    const preview = {
      tiffinCount: 8,
      lineItems: [{ label: "Tiffins", amount: 100 }],
      adjustments: [{ label: "Duration discount", amount: 5 }],
      taxLines: [{ name: "HST", ratePct: 13, amount: 12.35 }],
      total: 107.35,
    } as unknown as PricingResult;
    const text = estimateCopyText({
      firstName: "Asha", plan: "Veg", meal: "Standard", freq: "Weekdays", eatingDays: ["mon", "wed"], durationWeeks: 4,
      preview, toType: ["A1"], coinsUsed: 10, link: "L", money: (n) => `$${n}`,
    });
    expect(text).toBe([
      "Hi Asha! Here is your TiffinGrab estimate:",
      "",
      "*Meal:* Veg · Standard",
      "*Delivery:* Weekdays (eating Mon, Wed)",
      "*Duration:* 4 weeks · 8 tiffins",
      "",
      "Tiffins: $100",
      "Duration discount: -$5",
      "HST (13%): $12.35",
      "*Total: $107.35*",
      "",
      "*Coupon code to enter at checkout:*",
      "```A1```",
      "",
      "*Coins to use at checkout:* 10",
      "",
      "Order here: L",
    ].join("\n"));
  });
});

describe("meal orders", () => {
  const mv = { ...values, planKey: "fx", frequencyKey: "sun_wed", unitsPerDelivery: [3, 4] } as OrderFormValues;
  const mctx: OrderInputCtx = { ...ctx, quantity: true };
  const rules = { limits: { min: 2, max: 14 }, weekStartDay: "sun" as const };

  it("sends the split, persons 1, no eating days, add-ons or weekend flags", () => {
    const sel = buildOrderInput({ ...mv, persons: 3 }, mctx).selections;
    expect(sel).toMatchObject({ unitsPerDelivery: [3, 4], persons: 1, eatingDays: [], includeSaturday: false, includeSunday: false, addonSelections: [] });
    expect(sel).not.toHaveProperty("dishPicks");
    expect(sel).not.toHaveProperty("trialDays");
  });

  it("meal trial sends the meal count as trialDays and no split", () => {
    const sel = buildOrderInput({ ...mv, mealSizeId: "trial" }, { ...mctx, trialMeals: 5 }).selections;
    expect(sel).toMatchObject({ trialDays: 5, frequencyKey: "trial-freq", eatingDays: [] });
    expect(sel).not.toHaveProperty("unitsPerDelivery");
  });

  it("a days order never carries unitsPerDelivery, even when the form holds one", () => {
    expect(buildOrderInput({ ...values, unitsPerDelivery: [3, 4] } as OrderFormValues, ctx).selections).not.toHaveProperty("unitsPerDelivery");
  });

  it("fitSplit keeps a valid split and refits an invalid one", () => {
    expect(fitSplit([3, 4], ["wed", "sun"], rules)).toEqual([3, 4]);
    expect(fitSplit([5], ["wed", "sun"], rules)).toEqual([2, 3]);
    expect(fitSplit(undefined, ["sun"], rules)).toEqual([2]);
    expect(fitSplit([20], ["sun"], rules)).toEqual([14]);
    expect(fitSplit([1, 1], [], rules)).toEqual([]);
  });

  it("moveMeal moves one meal and never empties a delivery", () => {
    expect(moveMeal([3, 4], 1, 0)).toEqual([4, 3]);
    expect(moveMeal([1, 4], 0, 1)).toEqual([1, 4]);
  });

  it("startDayOk offers only delivery days for a meal plan", () => {
    const o = { quantity: true, trial: false, trialWeekdays: [], deliveryWeekdays: ["sun"] } as const;
    expect(startDayOk("mon", o)).toBe(false);
    expect(startDayOk("sun", o)).toBe(true);
    const indian = { quantity: false, trial: false, trialWeekdays: [], deliveryWeekdays: [] } as const;
    expect(startDayOk("sat", indian)).toBe(false);
    expect(startDayOk("mon", indian)).toBe(true);
    const bowls = { ...indian, deliveryWeekdays: ["sun"] } as const;
    expect([startDayOk("mon", bowls), startDayOk("sun", bowls)]).toEqual([false, true]);
    expect(startDayOk("tue", { ...indian, deliveryWeekdays: ["mon", "wed", "fri"] })).toBe(false);
    expect(startDayOk("tue", { ...indian, trial: true, trialWeekdays: ["tue"] })).toBe(true);
    expect(startDayOk("wed", { ...indian, trial: true, trialWeekdays: ["tue"] })).toBe(false);
  });

  it("renewalStartDay lands on a delivery day for meals and a weekday otherwise", () => {
    expect(renewalStartDay("2026-12-07", { quantity: true, deliveryWeekdays: ["sun"] })).toBe("2026-12-13");
    expect(renewalStartDay("2026-12-12", { quantity: false, deliveryWeekdays: [] })).toBe(firstWeekdayOnOrAfter("2026-12-12"));
    expect(renewalStartDay("2026-12-12", { quantity: false, deliveryWeekdays: ["sun"] })).toBe("2026-12-13");
  });

  it("estimateLink appends the split", () => {
    const q = { planKey: "fx", mealSizeId: "std", frequencyKey: "sun_wed", eatingDays: [], durationWeeks: 4, addonSelections: [], codes: [], coins: 0 };
    expect(estimateLink("https://x", { ...q, unitsPerDelivery: [3, 4] })).toBe("https://x/subscribe?" + quoteLinkQuery(q) + "&u=3,4");
    expect(estimateLink("https://x", q)).toBe("https://x/subscribe?" + quoteLinkQuery(q));
  });

  it("estimateCopyText names the brand", () => {
    const preview = { tiffinCount: 14, lineItems: [], adjustments: [], taxLines: [], total: 140 } as unknown as PricingResult;
    const text = estimateCopyText({
      firstName: "Asha", plan: "Fx", meal: "Standard", freq: "Fx", eatingDays: [], durationWeeks: 2, brand: "HealthGrab",
      preview, toType: [], link: "L", money: (n) => `$${n}`, meals: { split: [3, 4], weekdays: ["wed", "sun"] },
    });
    expect(text.startsWith("Hi Asha! Here is your HealthGrab estimate:")).toBe(true);
  });

  it("estimateCopyText speaks in meals", () => {
    const preview = { tiffinCount: 14, lineItems: [{ label: "Meals (14 × $10)", amount: 140 }], adjustments: [], taxLines: [], total: 140 } as unknown as PricingResult;
    const text = estimateCopyText({
      firstName: "Asha", plan: "Fx", meal: "Standard", freq: "Fx Sun and Wed", eatingDays: [], durationWeeks: 2,
      preview, toType: [], link: "L", money: (n) => `$${n}`, meals: { split: [3, 4], weekdays: ["wed", "sun"] },
    });
    expect(text).toContain("*Delivery:* Fx Sun and Wed (Wed 3 · Sun 4)");
    expect(text).toContain("· 14 meals");
    expect(text).not.toMatch(/\btiffins?\b|eating|bowl/i);
  });
});

describe("meal draft helpers", () => {
  it("trialMode counts meals, not days, for a quantity plan", () => {
    expect(trialMode(true, 6, 2)).toEqual({ multiDay: false, mealMin: 2, mealMax: 6 });
  });

  it("trialMode keeps the Indian multi-day rule", () => {
    expect(trialMode(false, 3, null).multiDay).toBe(true);
    expect(trialMode(false, 1, null).multiDay).toBe(false);
    expect(trialMode(false, null, null)).toEqual({ multiDay: false, mealMin: 1, mealMax: 0 });
  });

  it("previewKey changes with the split and the trial meals", () => {
    expect(previewKey({ unitsPerDelivery: [3, 4] })).not.toBe(previewKey({ unitsPerDelivery: [4, 3] }));
    expect(previewKey({ trialMeals: 4 })).not.toBe(previewKey({ trialMeals: 5 }));
    expect(previewKey({})).toBe("|");
  });
});

describe("missingFields", () => {
  const base = { estimateOnly: false, mealSizeId: "std", startDate: "2026-11-02", isTrial: false, trialStartOk: true, addressLine: "x", city: "y", postalCode: "z", realPayments: true, paymentMethodId: "p" };

  it("order page asks only for meal and start date", () => {
    expect(missingFields({ ...base, page: "order", mealSizeId: "", startDate: "", addressLine: "" })).toEqual(["meal size", "start date"]);
  });

  it("payment page adds address and payment method", () => {
    expect(missingFields({ ...base, page: "payment", addressLine: "", city: "", postalCode: "", paymentMethodId: null }))
      .toEqual(["address", "city", "postal code", "payment method"]);
  });

  it("trial start must land on a trial day", () => {
    expect(missingFields({ ...base, page: "order", isTrial: true, trialStartOk: false })).toEqual(["a start date on a trial day"]);
  });

  it("estimate never needs a start date or address", () => {
    expect(missingFields({ ...base, estimateOnly: true, startDate: "", addressLine: "", isTrial: true, trialStartOk: false })).toEqual([]);
  });

  it("no page set means one page: everything counts", () => {
    expect(missingFields({ ...base, startDate: "", city: "" })).toEqual(["start date", "city"]);
  });
});

describe("add-ons by ordering", () => {
  const addons = [{ key: "raita" }] as never;
  it("offers a days plan's add-ons, and none for a trial or a meal plan", () => {
    expect(eligibleAddonsFor({ addons }, { trial: false, quantity: false })).toBe(addons);
    expect(eligibleAddonsFor({ addons }, { trial: true, quantity: false })).toEqual([]);
    expect(eligibleAddonsFor({ addons }, { trial: false, quantity: true })).toEqual([]);
    expect(eligibleAddonsFor(undefined, { trial: false, quantity: false })).toEqual([]);
  });
  it("keeps add-ons when the draft flips from meals back to days, so a renewal prefill survives", () => {
    expect(orderingFlipDrops(false)).toEqual({ addons: false, split: true });
    expect(orderingFlipDrops(true)).toEqual({ addons: true, split: false });
  });
});
