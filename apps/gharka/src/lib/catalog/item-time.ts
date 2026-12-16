import { sql } from "drizzle-orm";

/**
 * The id of the meal time a meal size item is delivered at, for a query that names `meal_size_items` as `i`.
 * It is the item's category's own time, else the meal time with the category's key.
 */
export const itemTimeId = sql`coalesce(
  (SELECT l.meal_time_id FROM category_meal_times l
    JOIN dish_categories lc ON lc.id = l.category_id AND lc.organization_id = l.organization_id
    JOIN meal_times lt ON lt.id = l.meal_time_id AND lt.organization_id = l.organization_id
    WHERE lc.organization_id = i.organization_id AND lc.key = i.category ORDER BY lt.active DESC, lt.key = lc.key DESC, lt.sort_order, lt.rowid LIMIT 1),
  (SELECT id FROM meal_times WHERE organization_id = i.organization_id AND key = i.category))`;
