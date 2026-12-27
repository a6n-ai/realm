// What the food of each delivery cost: the day list's meal choice, run over a whole range from a few batched queries.
import { mondayOfIso } from "@foundry/commons/util/dates";
import { sql, type SQL } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import { itemSlot, itemSlotLabel, itemTimeIds } from "../catalog/item-time";
import { servingsOf, totals } from "../kitchen/nutrition";
import { type MealItem, type MenuDish, mealFor, pickDish } from "../menu/meal-for";

/** What an order says about the food it gets. */
export type FoodOrder = { id: string; mealSizeId: string | null; meals: string; planId: string | null; planKey: string | null; vegOnly: number | null };
/** `noRecipe` holds the dish names that could not be costed; `noDish` counts meals with no menu or meal size to go by. */
export type MealCost = { aed: number; noRecipe: string[]; noDish: number };

type Item = MealItem & { mealSizeId: string; time: string };
type Dish = MenuDish & { name: string; offeredIds: string[] };

const DAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const dayKey = (date: string) => DAY_KEYS[(new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7]!;
const push = <K, V>(map: Map<K, V[]>, key: K, value: V) => void (map.get(key)?.push(value) ?? map.set(key, [value]));

/**
 * `due` selects `FROM deliveries dl JOIN orders o ...` with the range's WHERE; `from` and `to` bound the menu weeks.
 * Returns a pricer for one order on one date.
 */
export async function foodCosts(db: CrmDb, org: string, due: SQL, from: string, to: string): Promise<(order: FoodOrder, date: string) => MealCost> {
  const weeks = sql`SELECT id FROM menu_weeks WHERE organization_id = ${org} AND status = 'released' AND food_category = 'tiffin'
    AND week_start >= ${mondayOfIso(from)} AND week_start <= ${to}`;
  const onMenu = sql`SELECT dish_id FROM menu_items WHERE organization_id = ${org} AND menu_week_id IN (${weeks})`;
  const [sizeItems, menu, links, lines, picks] = await Promise.all([
    db.all<Item>(sql`SELECT i.meal_size_id AS mealSizeId, ${itemSlot} AS category, ${itemSlotLabel} AS label, i.tu_amount AS tuAmount, c.tu_unit_size AS tuUnitSize, t.key AS time
      FROM meal_size_items i
      JOIN dish_categories c ON c.organization_id = i.organization_id AND c.key = i.category
      JOIN meal_times t ON t.organization_id = i.organization_id AND t.id IN ${itemTimeIds}
      WHERE i.organization_id = ${org} AND i.meal_size_id IN (SELECT o.meal_size_id ${due}) ORDER BY i.sort_order`),
    db.all<{ weekStart: string; day: string; category: string; dishId: string; name: string; veg: number; active: number; isDefault: number; position: number }>(
      sql`SELECT w.week_start AS weekStart, mi.day_of_week AS day, c.key || coalesce('@' || t.key, '') AS category, d.id AS dishId, d.name, d.veg, d.active,
          mi.is_default AS isDefault, mi.position
        FROM menu_items mi
        JOIN menu_weeks w ON w.id = mi.menu_week_id AND w.organization_id = mi.organization_id
        JOIN dish_categories c ON c.id = mi.category_id AND c.organization_id = mi.organization_id
        LEFT JOIN meal_times t ON t.id = mi.meal_time_id AND t.organization_id = mi.organization_id
        JOIN dishes d ON d.id = mi.dish_id AND d.organization_id = mi.organization_id
        WHERE mi.organization_id = ${org} AND mi.menu_week_id IN (${weeks}) ORDER BY w.week_start, c.sort_order, t.sort_order, mi.position, mi.rowid`,
    ),
    db.all<{ dishId: string; planId: string; planKey: string }>(sql`SELECT l.dish_id AS dishId, l.plan_id AS planId, p.key AS planKey FROM dish_plans l
      JOIN plans p ON p.id = l.plan_id AND p.organization_id = l.organization_id
      WHERE l.organization_id = ${org} AND l.dish_id IN (${onMenu})`),
    db.all<{ dishId: string; planKey: string; gramsM: number; buyPerKg: number; yield: number }>(sql`SELECT r.dish_id AS dishId, r.plan_key AS planKey,
        r.grams_m AS gramsM, i.buy_per_kg AS buyPerKg, i.yield
      FROM recipe_lines r JOIN ingredients i ON i.id = r.ingredient_id AND i.organization_id = r.organization_id
      WHERE r.organization_id = ${org} AND r.dish_id IN (${onMenu})`),
    db.all<{ orderId: string; weekStart: string; day: string; category: string; dishId: string }>(sql`SELECT s.order_id AS orderId, w.week_start AS weekStart,
        s.day_of_week AS day, c.key || coalesce('@' || t.key, '') AS category, s.dish_id AS dishId
      FROM meal_selections s
      JOIN menu_weeks w ON w.id = s.menu_week_id AND w.organization_id = s.organization_id
      JOIN dish_categories c ON c.id = s.category_id AND c.organization_id = s.organization_id
      LEFT JOIN meal_times t ON t.id = s.meal_time_id AND t.organization_id = s.organization_id
      WHERE s.organization_id = ${org} AND s.menu_week_id IN (${weeks})`),
  ]);

  const perServing = new Map<string, Parameters<typeof totals>[0][number][]>();
  for (const l of lines) push(perServing, `${l.dishId}|${l.planKey}`, { gramsM: l.gramsM, ingredient: { kcal: 0, protein: 0, carbs: 0, fat: 0, fibre: 0, buyPerKg: l.buyPerKg, yield: l.yield } });
  const serving = new Map([...perServing].map(([key, ls]) => [key, totals(ls).costAed]));

  const items = new Map<string, Item[]>();
  for (const i of sizeItems) push(items, i.mealSizeId, i);
  const offered = new Map<string, { planId: string; planKey: string }[]>();
  for (const l of links) push(offered, l.dishId, l);
  const menus = new Map<string, Dish[]>();
  for (const m of menu) {
    const plans = offered.get(m.dishId) ?? [];
    push(menus, `${m.weekStart}|${m.day}`, {
      dishId: m.dishId,
      name: m.name,
      category: m.category,
      position: m.position,
      isDefault: Boolean(m.isDefault),
      active: Boolean(m.active),
      veg: Boolean(m.veg),
      // As the kitchen's list: a plan with no recipe for the dish may not have it.
      planIds: plans.filter((p) => serving.has(`${m.dishId}|${p.planKey}`)).map((p) => p.planId),
      offeredIds: plans.map((p) => p.planId),
    });
  }
  const choices = new Map<string, Map<string, string>>();
  for (const p of picks) {
    const key = `${p.orderId}|${p.weekStart}|${p.day}`;
    choices.set(key, (choices.get(key) ?? new Map<string, string>()).set(p.category, p.dishId));
  }

  // Most orders of a meal size eat the same thing on a day, so each combination is worked out once.
  const memo = new Map<string, MealCost>();
  return (order, date) => {
    const weekDay = `${mondayOfIso(date)}|${dayKey(date)}`;
    const choice = choices.get(`${order.id}|${weekDay}`);
    const key = `${date}|${order.mealSizeId}|${order.meals}|${choice ? order.id : ""}`;
    const done = memo.get(key);
    if (done) return done;

    const out: MealCost = { aed: 0, noRecipe: [], noDish: 0 };
    memo.set(key, out);
    const picked = order.meals.split(",");
    const cooked = (items.get(order.mealSizeId ?? "") ?? []).filter((i) => picked.includes(i.time));
    const today = menus.get(weekDay);
    if (!order.planId || !cooked.length || !today) {
      out.noDish = Math.max(1, cooked.length);
      return out;
    }
    const plan = { id: order.planId, vegOnly: Boolean(order.vegOnly) };
    for (const { item, dish } of mealFor(plan, cooked, today, () => 0, choice)) {
      if (dish) {
        out.aed += (serving.get(`${dish.dishId}|${order.planKey}`) ?? 0) * servingsOf(item.tuAmount, item.tuUnitSize);
        continue;
      }
      // Nothing costable: name the dish the menu meant for them, if it only lacks a recipe.
      const meant = pickDish(today.map((d) => ({ ...d, planIds: d.offeredIds })), plan, item.category, choice?.get(item.category));
      if (meant) out.noRecipe.push(meant.name);
      else out.noDish += 1;
    }
    return out;
  };
}
