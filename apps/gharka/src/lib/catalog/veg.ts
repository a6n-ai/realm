// The one vegetarian rule, run on every write that could break it. Pure and import-free: the importer runs it under node.

export type VegReason = "veg_plan" | "veg_dish";
export type VegCheck = { ok: true } | { ok: false; reason: VegReason };

/** A vegetarian plan takes only vegetarian dishes, and a vegetarian dish only vegetarian ingredients. */
export function vegCheck(planVegOnly: boolean, dishVeg: boolean, ingredients: readonly { veg: boolean }[] = []): VegCheck {
  if (planVegOnly && !dishVeg) return { ok: false, reason: "veg_plan" };
  if (dishVeg && ingredients.some((i) => !i.veg)) return { ok: false, reason: "veg_dish" };
  return { ok: true };
}
