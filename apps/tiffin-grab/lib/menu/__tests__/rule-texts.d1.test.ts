import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { setPlans } from "../dish-categories.d1";
import { saveRule } from "../meal-rules.d1";
import { listRuleTextsForOrder } from "../rule-texts.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

let n = 0;
const tag = () => `${Date.now().toString(36)}${(n += 1)}`;

describe("rule-texts.d1", () => {
  it("resolves category, plan and dish labels into sentences and respects written descriptions", async () => {
    const k = tag();
    const { order } = await seedOrder(h.db, "active");
    const [nv] = await h.db.insert(s.plans).values({ key: `nv${k}`, name: `Non-Veg ${k}` } as never).returning();
    const [cat] = await h.db.insert(s.dishCategories).values({ key: `curry_${k}`, label: "Curry", enabled: true } as never).returning();
    await setPlans(h.db, cat!.id, [order.planId, nv!.id]);

    const autoRule = await saveRule(h.db, {
      name: `Limit ${k}`,
      scopePlanPublicId: order.planId,
      matchMode: "all",
      action: "max_qualifying",
      actionValue: 1,
      conditions: [
        { field: "dish_plan", operator: "is", valuePublicIds: [nv!.id] },
        { field: "category", operator: "is", valueKeys: [cat!.key] },
      ],
    });
    const customRule = await saveRule(h.db, {
      name: `Custom ${k}`,
      description: "Custom rule text",
      scopePlanPublicId: order.planId,
      scopeMealSizePublicId: order.mealSizeId,
      matchMode: "all",
      action: "forbid",
      conditions: [{ field: "dish_name", operator: "contains", valueText: "chili" }],
    });

    const texts = await listRuleTextsForOrder(h.db, order.planId, order.mealSizeId);
    expect(texts).toEqual(
      expect.arrayContaining([
        { publicId: autoRule.publicId, text: `You can choose at most 1 Non-Veg ${k} Curry in this meal.` },
        { publicId: customRule.publicId, text: "Custom rule text" },
      ]),
    );
    expect((await listRuleTextsForOrder(h.db, nv!.id, null)).map((r) => r.publicId)).not.toContain(autoRule.publicId);
  });
});
