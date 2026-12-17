/** `text` is what is wrong; `how` is the steps on screen that fix it. */
export type SaleNeed = { text: string; how: string; to: "meal-sizes" | "dishes" | "plans" };
export type PlanSale = { state: "on_sale" | "not_on_sale" | "retired"; needs: SaleNeed[] };

/** A category a plan's meal sizes use and the plan has no dish for, so that meal is not sold. */
export type Dishless = { category: string; sizes: string[]; vegOnly: boolean };

/** What a plan still lacks before customers can buy it. Derived from what the catalogue holds; nothing is stored. */
export function planSale(plan: { active: boolean; sizes: { active: boolean }[]; categories: string[]; dishes: number }, sellableSizes: number, dishless: readonly Dishless[] = [], warnings: readonly SaleNeed[] = []): PlanSale {
  if (!plan.active) return { state: "retired", needs: [] };
  const needs: SaleNeed[] = [];
  if (!plan.sizes.some((s) => s.active)) needs.push({ text: "Tick a portion size on this plan", how: "Press the pencil on this plan, tick a size under Portion sizes, then Save.", to: "plans" });
  if (!sellableSizes && !dishless.length && !warnings.some((w) => w.to === "meal-sizes")) needs.push({ text: "Add a meal size with its meals and a price", how: "Open Meal sizes and press New meal size. Pick this plan, tick its meals with at least one lunch or dinner, set the price and save.", to: "meal-sizes" });
  if (!plan.categories.length) needs.push({ text: "Pick the dish categories it uses", how: "Press the pencil on this plan, tick the meals it has under Categories, then Save.", to: "plans" });
  if (!plan.dishes) needs.push({ text: "Offer at least one dish to this plan", how: "Open Dishes and open a dish. Press Add recipe for this plan, then tick this plan in the dish's plans.", to: "dishes" });
  const state = needs.length || !sellableSizes ? "not_on_sale" : "on_sale";
  for (const d of dishless) needs.push({ text: `Offer a ${d.vegOnly ? "vegetarian " : ""}${d.category} dish to this plan. ${d.category} is not sold on ${d.sizes.join(", ")} until then`, how: `Open Dishes and open a ${d.vegOnly ? "vegetarian " : ""}${d.category} dish. Press Add recipe for this plan, then tick this plan in the dish's plans. If this plan should not have ${d.category}, take it out of ${d.sizes.join(", ")} in Meal sizes instead.`, to: "dishes" });
  needs.push(...warnings);
  return { state, needs };
}
