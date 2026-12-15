import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { DEFAULT_MEAL_TYPES } from "../meal-types";
import { getMealTypes, setMealTypes } from "../meal-types-settings.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

describe("meal-types-settings.d1", () => {
  it("falls back to defaults, saves valid settings, and rejects invalid config", async () => {
    expect(await getMealTypes(h.db)).toEqual(DEFAULT_MEAL_TYPES);

    const next = {
      tiffin: { accent: "#112233", titlePrefix: "Daily Tiffin" },
      healthy: { accent: "#445566", titlePrefix: "Fresh Bowls" },
    };
    await setMealTypes(h.db, next, { actorId: "usr_admin", now: () => 5000 });
    expect(await getMealTypes(h.db)).toEqual(next);

    await expect(setMealTypes(h.db, { ...next, tiffin: { accent: "bad", titlePrefix: "X" } })).rejects.toThrow(/Invalid meal types/);
    expect(await getMealTypes(h.db)).toEqual(next);

    await h.db.update(s.app).set({ mealTypes: { bad: true } } as never);
    expect(await getMealTypes(h.db)).toEqual(DEFAULT_MEAL_TYPES);
  });
});
