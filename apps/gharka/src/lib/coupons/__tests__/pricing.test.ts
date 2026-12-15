import { expect, test } from "vitest";
import { priceOrder } from "../../discounts/pricing";
import { couponOff, refusalText } from "../pricing";

// 6 days at AED 90: 54000 fils before any discount.
const price = (discount = 0) => ({ gross: 54_000, discount, total: 54_000 - discount });
const pct = (p: number, minOrder = 0) => ({ pct: p * 100, amount: null, minOrder });
const fixed = (aed: number, minOrder = 0) => ({ pct: null, amount: aed * 100, minOrder });

test("a percent coupon takes its share of what is left after the automatic discounts", () => {
  expect(couponOff(pct(10), price(), null)).toEqual({ ok: true, off: 5_400 });
  // 10% of 54000 - 5400 = 48600.
  expect(couponOff(pct(10), price(5_400), null)).toEqual({ ok: true, off: 4_860 });
});

test("a percent is rounded to the fil, half up", () => {
  expect(couponOff({ pct: 333, amount: null, minOrder: 0 }, { gross: 1_001, discount: 0, total: 1_001 }, null)).toEqual({ ok: true, off: 33 });
  expect(couponOff({ pct: 500, amount: null, minOrder: 0 }, { gross: 1_010, discount: 0, total: 1_010 }, null)).toEqual({ ok: true, off: 51 });
});

test("a fixed coupon takes its amount, never more than the order", () => {
  expect(couponOff(fixed(20), price(), null)).toEqual({ ok: true, off: 2_000 });
  expect(couponOff(fixed(1_000), price(), null)).toEqual({ ok: true, off: 54_000 });
});

test("the automatic discounts and the coupon together stay under the cap", () => {
  // Cap 15% of 54000 is 8100; the automatic discount took 5400, so 2700 is left.
  expect(couponOff(pct(10), price(5_400), 1_500)).toEqual({ ok: true, off: 2_700 });
  expect(couponOff(fixed(50), price(5_400), 1_500)).toEqual({ ok: true, off: 2_700 });
  // A coupon that fits under the cap is not touched.
  expect(couponOff(fixed(10), price(5_400), 1_500)).toEqual({ ok: true, off: 1_000 });
});

test("a coupon with no room under the cap is refused, not recorded as a zero", () => {
  expect(couponOff(pct(10), price(5_400), 1_000)).toEqual({ ok: false, code: "coupon_not_valid" });
  expect(couponOff(fixed(5), price(8_100), 1_500)).toEqual({ ok: false, code: "coupon_not_valid" });
});

test("the cap is floored to a fil like priceOrder's", () => {
  // 15.01% of 1001 is 150.25: 150 fils.
  expect(couponOff(fixed(100), { gross: 1_001, discount: 0, total: 1_001 }, 1_501)).toEqual({ ok: true, off: 150 });
});

test("the minimum is judged on the total after the automatic discounts", () => {
  // 54000 - 5400 = 48600 fils to pay: AED 486 is met, AED 486.01 is not.
  expect(couponOff(pct(10, 48_600), price(5_400), null)).toEqual({ ok: true, off: 4_860 });
  expect(couponOff(pct(10, 48_601), price(5_400), null)).toEqual({ ok: false, code: "coupon_minimum" });
  expect(couponOff(pct(10, 54_000), price(5_400), null)).toEqual({ ok: false, code: "coupon_minimum" });
});

test("priceOrder's own cap and the coupon's agree: together they never pass it", () => {
  const rules = [{ label: "Month", kind: "delivery" as const, targetId: null, pct: 2_000 }];
  const auto = priceOrder(9_000, 6, rules, { periodId: "dur_day", maxPct: 2_500 });
  expect(auto.discount).toBe(10_800);
  const coupon = couponOff(pct(50), { gross: auto.gross, discount: auto.discount, total: auto.total }, 2_500);
  expect(coupon).toEqual({ ok: true, off: 2_700 });
  expect(auto.discount + (coupon.ok ? coupon.off : 0)).toBe(Math.floor((auto.gross * 2_500) / 10_000));
});

test("every refusal reads as plain words", () => {
  expect(refusalText("coupon_minimum", 300)).toBe("This code needs an order of at least AED 300.");
  expect(refusalText("coupon_unknown")).toBe("That code is not valid.");
  expect(refusalText("coupon_used")).toBe("You have already used that code.");
});
