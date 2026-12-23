import { expect, test } from "vitest";
import { defaultSize, plateWidth, slugKey } from "../pick";
import { createPortionSizeSchema } from "../schemas";

test("slugKey makes a fixed key from the name", () => {
  expect(slugKey("Extra Large", new Set())).toBe("extra_large");
  expect(slugKey("XL", new Set(["xl"]))).toBe("xl_2");
  expect(slugKey("!!!", new Set())).toBe("size");
});

test("defaultSize picks the scale closest to 1.00, first on a tie", () => {
  const scales = (...n: number[]) => n.map((scale) => ({ scale }));
  expect(defaultSize(scales(85, 115))).toEqual({ scale: 85 });
  expect(defaultSize(scales(85, 100, 115))).toEqual({ scale: 100 });
  expect(defaultSize(scales(70))).toEqual({ scale: 70 });
  expect(defaultSize([])).toBeUndefined();
});

test("plateWidth grows with scale and stays in bounds", () => {
  expect(plateWidth(100)).toBe(80);
  expect(plateWidth(10)).toBe(56);
  expect(plateWidth(500)).toBe(112);
});

test("a scale is 0.1 to 5 with at most two decimals", () => {
  const ok = (scale: number) => createPortionSizeSchema.safeParse({ name: "x", scale, sortOrder: 0, active: true }).success;
  expect([0.1, 0.85, 1.3, 2.01, 5].every(ok)).toBe(true);
  expect([0.09, 0.855, 5.01].some(ok)).toBe(false);
});
