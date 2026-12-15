import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import { DEFAULT_PICK_RULE, type PickRule } from "../orders/meal-pick";
import { CYCLE_DAYS, DEFAULT_CYCLE_START } from "./cycle";

/** The kitchen's settings bag; empty until the import or a staff save writes it. */
export async function kitchenData(db: CrmDb, org: string): Promise<Record<string, unknown>> {
  const [row] = await db.all<{ data: string }>(sql`SELECT data FROM kitchen_settings WHERE organization_id = ${org}`);
  return row ? (JSON.parse(row.data) as Record<string, unknown>) : {};
}

/** The first date of the menu cycle, and how many days it runs before it repeats. */
export async function menuCycle(db: CrmDb, org: string): Promise<{ cycleStart: string; menuCycleDays: number }> {
  const data = await kitchenData(db, org);
  return {
    cycleStart: typeof data.cycleStart === "string" ? data.cycleStart : DEFAULT_CYCLE_START,
    menuCycleDays: typeof data.menuCycleDays === "number" ? data.menuCycleDays : CYCLE_DAYS,
  };
}

/** The saved meal-pick minimums; a missing or non-whole value reads as the default. Meals start at 1, main meals at 0. */
export async function pickRule(db: CrmDb, org: string): Promise<PickRule> {
  const data = await kitchenData(db, org);
  const whole = (v: unknown, floor: number, fallback: number) => (Number.isInteger(v) && (v as number) >= floor ? (v as number) : fallback);
  return { minMeals: whole(data.minMeals, 1, DEFAULT_PICK_RULE.minMeals), minMain: whole(data.minMain, 0, DEFAULT_PICK_RULE.minMain) };
}
