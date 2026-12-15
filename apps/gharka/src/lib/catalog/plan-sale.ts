export type SaleNeed = { text: string; to: "meal-sizes" | "dishes" | "plans" };
export type PlanSale = { state: "on_sale" | "not_on_sale" | "retired"; needs: SaleNeed[] };

/** What a plan still lacks before customers can buy it. Derived from what the catalogue holds; nothing is stored. */
export function planSale(plan: { active: boolean; sizes: { active: boolean }[]; categories: string[]; dishes: number }, sellableSizes: number): PlanSale {
  if (!plan.active) return { state: "retired", needs: [] };
  const needs: SaleNeed[] = [];
  if (!plan.sizes.some((s) => s.active)) needs.push({ text: "Tick a portion size on this plan", to: "plans" });
  if (!sellableSizes) needs.push({ text: "Add a meal size with its meals and a price", to: "meal-sizes" });
  if (!plan.categories.length) needs.push({ text: "Pick the dish categories it uses", to: "plans" });
  if (!plan.dishes) needs.push({ text: "Offer at least one dish to this plan", to: "dishes" });
  return { state: needs.length ? "not_on_sale" : "on_sale", needs };
}
