import { eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { APP_DEFAULTS } from "@/db/schema/app-defaults";
import { commit, guard } from "./batch.d1";
import { DEFAULT_MEAL_TYPES, parseMealTypes, type MealTypesSettings } from "./meal-types";

export async function getMealTypes(db: Db): Promise<MealTypesSettings> {
  const [row] = await db.select({ mt: s.app.mealTypes }).from(s.app).limit(1);
  if (!row?.mt) return DEFAULT_MEAL_TYPES;
  try {
    return parseMealTypes(row.mt);
  } catch {
    return DEFAULT_MEAL_TYPES;
  }
}

class RaceLost extends Error {}

export async function setMealTypes(
  db: Db,
  cfg: MealTypesSettings,
  fx: { actorId?: string | null; now?: () => number } = {},
): Promise<void> {
  const parsed = parseMealTypes(cfg);
  const stamp = fx.now?.() ?? Date.now();
  for (let attempt = 0; attempt < 3; attempt++) {
    const [row] = await db.select({ id: s.app.id }).from(s.app).limit(1);
    try {
      await commit(
        db,
        row
          ? [
              guard("EXISTS (SELECT 1 FROM app WHERE id = ?)", [row.id]),
              db.update(s.app).set({ mealTypes: parsed, updatedBy: fx.actorId ?? null, updatedAt: stamp } as never).where(eq(s.app.id, row.id)),
            ]
          : [
              guard("NOT EXISTS (SELECT 1 FROM app)", []),
              db.insert(s.app).values({ ...APP_DEFAULTS, mealTypes: parsed, createdBy: fx.actorId ?? null, updatedBy: fx.actorId ?? null } as never),
            ],
        () => new RaceLost(),
      );
      return;
    } catch (e) {
      if (!(e instanceof RaceLost)) throw e;
    }
  }
  throw new Error("App settings changed concurrently. Try again.");
}
