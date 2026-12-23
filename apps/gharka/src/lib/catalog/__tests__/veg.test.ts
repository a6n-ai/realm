import { describe, expect, it } from "vitest";
import { vegCheck } from "../veg";

const paneer = { veg: true };
const chicken = { veg: false };

describe("vegCheck", () => {
  it("refuses a non-vegetarian dish for a vegetarian plan", () => {
    expect(vegCheck(true, false)).toEqual({ ok: false, reason: "veg_plan" });
    expect(vegCheck(true, true)).toEqual({ ok: true });
    expect(vegCheck(false, false)).toEqual({ ok: true });
  });

  it("refuses a non-vegetarian ingredient in a vegetarian dish", () => {
    expect(vegCheck(false, true, [paneer, chicken])).toEqual({ ok: false, reason: "veg_dish" });
    expect(vegCheck(false, true, [paneer])).toEqual({ ok: true });
    expect(vegCheck(false, false, [chicken])).toEqual({ ok: true });
  });
});
