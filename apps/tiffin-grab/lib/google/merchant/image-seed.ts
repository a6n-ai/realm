/** Which picture (by file name in the folder) shows which meal size. One dish, one picture, however many sizes and diets. */
export const IMAGE_MAP: Record<string, string> = {
  item4_large_veg: "4-items-thali",
  item4_large_nonveg: "4-items-thali",
  item4_regular_veg: "4-items-thali",
  item4_regular_nonveg: "4-items-thali",
  item5_large_veg: "5-items-thali",
  item5_large_nonveg: "5-items-thali",
  item5_regular_veg: "5-items-thali",
  item5_regular_nonveg: "5-items-thali",
  "trial-meal-veg-5-item": "5-items-thali",
  "trial-meal-non-veg-5-item": "5-items-thali",
  maharaja_veg: "maharaja-thali",
  maharaja_nonveg: "maharaja-thali",
  new_thali_veg: "new-thali-plan",
  new_thali_nonveg: "new-thali-plan",
  sabzi_only_large_veg: "veg-curry",
  sabzi_only_regular_veg: "veg-curry",
  sabzi_only_large_nonveg: "non-veg-curry",
  sabzi_only_regular_nonveg: "non-veg-curry",
  only_nonveg: "only-curries",
  small_thali: "veg-small-thali",
};

/** What a seed run would do: sizes to set (with their picture), sizes it leaves alone, and sizes it cannot do. */
export function seedPlan(sizeKeys: string[], existing: Record<string, string>, available: Set<string>) {
  const set: Record<string, string> = {};
  const kept: string[] = [];
  const noPicture: string[] = [];
  const missingFile: string[] = [];
  for (const key of sizeKeys) {
    const slug = IMAGE_MAP[key];
    if (!slug) noPicture.push(key);
    else if (existing[key]) kept.push(key);
    else if (!available.has(slug)) missingFile.push(key);
    else set[key] = slug;
  }
  return { set, kept, noPicture, missingFile };
}
