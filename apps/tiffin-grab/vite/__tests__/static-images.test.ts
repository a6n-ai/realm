import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { imageSize } from "../static-images";

describe("imageSize", () => {
  it("reads the size of a JPEG and a PNG", () => {
    expect(imageSize(readFileSync("public/landing/stock/hero-poster.jpg"))).toEqual({ width: expect.any(Number), height: expect.any(Number) });
    const png = imageSize(readFileSync("public/refer-card/tiffin.png"));
    expect(png.width).toBeGreaterThan(100);
    expect(png.height).toBeGreaterThan(100);
  });

  it("refuses a file it cannot read the size of", () => {
    expect(() => imageSize(Buffer.from("not an image"))).toThrow();
  });
});
