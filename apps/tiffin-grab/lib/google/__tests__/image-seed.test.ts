import { describe, expect, it } from "vitest";
import { IMAGE_MAP, seedPlan } from "../merchant/image-seed";

const ALL = new Set(Object.values(IMAGE_MAP));

describe("seedPlan", () => {
  it("gives each size the picture of its dish, and says which sizes it has no picture for", () => {
    const plan = seedPlan(["item4_large_veg", "item5_regular_nonveg", "maharaja_veg", "small_thali", "trial-meal-veg-5-item", "something_new"], {}, ALL);
    expect(plan.set).toEqual({
      item4_large_veg: "4-items-thali",
      item5_regular_nonveg: "5-items-thali",
      maharaja_veg: "maharaja-thali",
      small_thali: "veg-small-thali",
      "trial-meal-veg-5-item": "5-items-thali",
    });
    expect(plan.noPicture).toEqual(["something_new"]);
  });

  it("covers every size TiffinGrab lists today", () => {
    const listed = [
      "item4_large_nonveg", "item4_large_veg", "item4_regular_nonveg", "item4_regular_veg",
      "item5_large_nonveg", "item5_large_veg", "item5_regular_nonveg", "item5_regular_veg",
      "maharaja_nonveg", "maharaja_veg", "new_thali_nonveg", "new_thali_veg", "only_nonveg",
      "sabzi_only_large_nonveg", "sabzi_only_large_veg", "sabzi_only_regular_nonveg", "sabzi_only_regular_veg",
      "small_thali", "trial-meal-non-veg-5-item", "trial-meal-veg-5-item",
    ];
    expect(seedPlan(listed, {}, ALL).noPicture).toEqual([]);
  });

  it("leaves a size that already has an image alone", () => {
    const plan = seedPlan(["maharaja_veg", "small_thali"], { maharaja_veg: "/api/files/public/merchant/x/x.webp" }, ALL);
    expect(Object.keys(plan.set)).toEqual(["small_thali"]);
    expect(plan.kept).toEqual(["maharaja_veg"]);
  });

  it("does not point a size at a picture that is not in the folder", () => {
    const plan = seedPlan(["maharaja_veg", "small_thali"], {}, new Set(["maharaja-thali"]));
    expect(Object.keys(plan.set)).toEqual(["maharaja_veg"]);
    expect(plan.missingFile).toEqual(["small_thali"]);
  });
});
