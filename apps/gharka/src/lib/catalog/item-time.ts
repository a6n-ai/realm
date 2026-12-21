import { sql } from "drizzle-orm";

// All three are for a query that names `meal_size_items` as `i`; the last two also name `meal_times` as `t` and `dish_categories` as `c`.
const linked = sql`FROM category_meal_times l
  JOIN dish_categories lc ON lc.id = l.category_id AND lc.organization_id = l.organization_id
  WHERE lc.organization_id = i.organization_id AND lc.key = i.category`;
const several = sql`(SELECT count(*) ${linked}) > 1`;

/** Ids of the meal times a meal size item is delivered at: its category's times, else the meal time with the category's key. */
export const itemTimeIds = sql`(SELECT l.meal_time_id ${linked}
  UNION ALL SELECT kt.id FROM meal_times kt WHERE kt.organization_id = i.organization_id AND kt.key = i.category AND NOT EXISTS (SELECT 1 ${linked}))`;

/** What a day's menu and a customer's choice are keyed by: `curry`, or `curry@dinner` once the category has several meal times. */
export const itemSlot = sql`i.category || CASE WHEN ${several} THEN '@' || t.key ELSE '' END`;
export const itemSlotLabel = sql`c.label || CASE WHEN ${several} THEN ' · ' || t.label ELSE '' END`;
