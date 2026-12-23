import { describe, expect, it } from "vitest";
import plate from "../../assets/plates/balanced.webp";
import small from "../../assets/plates/balanced-240.webp";
import { avifOf } from "../photo";

describe("avifOf", () => {
  it("swaps every file in a srcSet and keeps the widths", () => {
    expect(avifOf(`${small} 240w, ${plate} 448w`)).toMatch(/balanced-240\S*\.avif 240w, \S*balanced\S*\.avif 448w$/);
  });
  it("leaves a picture without a twin alone", () => {
    expect(avifOf("https://example.com/dal.webp")).toBeUndefined();
    expect(avifOf(`${small} 240w, https://example.com/dal.webp 448w`)).toBeUndefined();
  });
});
