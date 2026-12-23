import { expect, test } from "vitest";
import { vatInside, vatText } from "../vat";

test("VAT is the part of the price it already includes", () => {
  expect(vatInside(9000, 500)).toBe(429);
  expect(vatInside(234000, 500)).toBe(11143);
  expect(vatInside(9000, 0)).toBe(0);
});

test("says what a total includes, and nothing when VAT is off", () => {
  expect(vatText(2340, 500)).toBe("Includes 5% VAT (AED 111.43)");
  expect(vatText(105, 500)).toBe("Includes 5% VAT (AED 5)");
  expect(vatText(2340, 0)).toBeNull();
});
