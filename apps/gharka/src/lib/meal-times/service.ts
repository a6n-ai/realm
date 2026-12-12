import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { MealTime } from "../orders/meal-pick";

export type MealTimeRow = MealTime & { id: string; sortOrder: number; active: boolean; multiplier: number }; // multiplier x100

const DAILY_COSTS = ["packagingPerDay", "deliveryPerDay", "labourPerDay"] as const;

export function createMealTimeService(db: CrmDb, org: string) {
  return {
    async list(): Promise<MealTimeRow[]> {
      const rows = await db.all<MealTimeRow>(sql`SELECT id, key, label, icon, main, sort_order AS sortOrder, active, price_multiplier AS multiplier
        FROM meal_times WHERE organization_id = ${org} ORDER BY sort_order, rowid`);
      return rows.map((r) => ({ ...r, main: Boolean(r.main), active: Boolean(r.active) }));
    },

    /** The daily cost that does not scale with the food, in fils. The settings hold AED. */
    async fixedFils(): Promise<number> {
      const [row] = await db.all<{ data: string }>(sql`SELECT data FROM kitchen_settings WHERE organization_id = ${org}`);
      const data = row ? (JSON.parse(row.data) as Record<string, unknown>) : {};
      return Math.round(DAILY_COSTS.reduce((sum, key) => sum + (Number(data[key]) || 0), 0) * 100);
    },
  };
}
