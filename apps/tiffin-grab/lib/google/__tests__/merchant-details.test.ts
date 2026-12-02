import { describe, expect, it } from "vitest";
import { cleanDetails } from "../merchant/details";

const origin = "https://tiffingrab.ca";

describe("cleanDetails", () => {
  it("keeps what was filled in, trimmed, and drops what is blank", () => {
    expect(cleanDetails({ title: "  Veg thali  ", description: "", brand: " ", productType: "Lunch" }, origin)).toEqual({ title: "Veg thali", productType: "Lunch" });
  });

  it("accepts every attribute", () => {
    const all = {
      title: "T",
      description: "D",
      link: "https://tiffingrab.ca/pricing",
      brand: "Tiffin Grab",
      productType: "Lunch",
      googleCategory: "5814",
    };
    expect(cleanDetails(all, origin)).toEqual(all);
  });

  it("ignores an availability: it is always in stock", () => {
    expect(cleanDetails({ availability: "OUT_OF_STOCK" }, origin)).toEqual({});
  });

  it("is empty when nothing is set, so the default listing applies", () => {
    expect(cleanDetails({}, origin)).toEqual({});
  });

  it.each([
    ["a title over 150 characters", { title: "x".repeat(151) }, /Title/],
    ["a description over 5000 characters", { description: "x".repeat(5001) }, /Description/],
    ["a brand over 70 characters", { brand: "x".repeat(71) }, /Brand/],
    ["a link to another site", { link: "https://example.com/pricing" }, /link/i],
    ["a link that only starts like ours", { link: "https://tiffingrab.ca.evil.example/" }, /link/i],
    ["a link that is not https", { link: "http://tiffingrab.ca/pricing" }, /link/i],
    ["a category that is not an id", { googleCategory: "food<script>" }, /category/i],
  ])("refuses %s", (_name, input, message) => {
    expect(() => cleanDetails(input, origin)).toThrow(message);
  });
});
