import { expect, test } from "vitest";
import { referHeadline } from "../offer-text";

const offer = { referrerCoins: 50, friendCoins: 50, coinValueFils: 10 };

test("the headline says what each side gets in dirhams", () => {
  expect(referHeadline(offer)).toBe("Give AED 5, get AED 5");
  expect(referHeadline({ ...offer, referrerCoins: 100 })).toBe("Give AED 5, get AED 10");
});

test("a side that gets nothing is not promised", () => {
  expect(referHeadline({ ...offer, referrerCoins: 0 })).toBe("Give a friend AED 5");
  expect(referHeadline({ ...offer, friendCoins: 0 })).toBe("Get AED 5 for each friend");
});
