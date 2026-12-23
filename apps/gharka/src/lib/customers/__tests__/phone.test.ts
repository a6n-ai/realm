import { describe, expect, test } from "vitest";
import { normalizePhone, phoneNeedle } from "../phone";

describe("normalizePhone", () => {
  test.each(["050 123 4567", "0501234567", "501234567", "971501234567", "00971501234567", "+971 050 123 4567", "+971 50-123-4567"])("%s is the one UAE mobile", (raw) => {
    expect(normalizePhone(raw)).toBe("+971501234567");
  });

  test("a UAE landline keeps its area code", () => {
    expect(normalizePhone("04 123 4567")).toBe("+97141234567");
  });

  test("a number from elsewhere is left alone", () => {
    expect(normalizePhone("+91 98765 43210")).toBe("+919876543210");
    expect(normalizePhone("0091 98765 43210")).toBe("+919876543210");
  });

  test("not a phone", () => {
    expect(normalizePhone("123")).toBeNull();
    expect(normalizePhone("call me")).toBeNull();
    expect(normalizePhone("")).toBeNull();
  });
});

test("a search for a local number finds the stored one", () => {
  expect(phoneNeedle("050 123")).toBe("50123");
  expect(phoneNeedle("asha")).toBe("asha");
  expect(phoneNeedle("0091")).toBe("91");
});
