import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { enabledCategories } from "@/lib/menu/dish-categories.d1";
import { RESOURCE_HOOKS_D1, type CatalogLoadCtx } from "../resource-hooks.d1";

let h: Awaited<ReturnType<typeof openD1>>;
let planId: string;
let sizeId: string;

beforeAll(async () => {
  h = await openD1();
  const [plan] = await h.db.insert(s.plans).values({ key: "veg", name: "Veg", foodCategory: "tiffin" } as never).returning();
  planId = plan!.id;
  const [cat] = await h.db.insert(s.dishCategories).values({ key: "sabzi", label: "Sabzi", enabled: true } as never).returning();
  await h.db.insert(s.categoryPlans).values({ categoryId: cat!.id, planId } as never);
  const [sz] = await h.db.insert(s.mealSizes).values({ key: "m1", name: "M1", planId, tier: "medium", kcalMin: 400, kcalMax: 600, basePrice: "10.00" } as never).returning();
  sizeId = sz!.id;
  await h.db.insert(s.mealSizeItems).values({ mealSizeId: sizeId, name: "Sabzi", category: "sabzi", planId, tuAmount: "1.50" } as never);
});

afterAll(async () => {
  await h.close();
});

describe("resource-hooks.d1", () => {
  it("builds meal-size extras, hydrates items, and formats discount dates in timezone", async () => {
    const categoryRows = await enabledCategories(h.db);
    const planRows = [{ id: planId, publicId: planId, name: "Veg", active: true, foodCategory: "tiffin" }];
    const ctx: CatalogLoadCtx = { categoryRows, allPlanRows: planRows, planRows, targetRows: [[{ id: "frq_1", publicId: "frq_1", name: "MF" }], [], []] };

    const extras = await RESOURCE_HOOKS_D1["meal-sizes"]!.extras!(h.db, ctx);
    expect(extras.plansByCategory?.sabzi).toEqual([{ value: planId, label: "Veg" }]);

    const raw = await h.db.select().from(s.mealSizes);
    const dtos = raw.map((r) => ({ publicId: r.id, name: r.name }));
    await RESOURCE_HOOKS_D1["meal-sizes"]!.hydrate!(h.db, dtos, raw as unknown as Record<string, unknown>[], ctx, "America/Toronto");
    expect((dtos[0] as Record<string, unknown>).items).toEqual([
      expect.objectContaining({ category: "sabzi", planId, tuAmount: "1.50" }),
    ]);

    const discDtos = [{ publicId: "dsc_1" }];
    await RESOURCE_HOOKS_D1.discounts!.hydrate!(
      h.db,
      discDtos,
      [{ id: "dsc_1", targetId: "frq_1", startsAt: Date.UTC(2026, 5, 1, 12, 0), endsAt: null }],
      ctx,
      "America/Toronto",
    );
    expect(discDtos[0]).toMatchObject({ targetId: "frq_1", startsAt: "2026-06-01", endsAt: "" });
  });

  it("lists only dishes of plans the viewer can see", async () => {
    const [other] = await h.db.insert(s.plans).values({ key: "other-client", name: "Other client plan", foodCategory: "tiffin" } as never).returning();
    await h.db.insert(s.dishes).values([
      { name: "Mine", planId, categoryKey: "sabzi" },
      { name: "Theirs", planId: other!.id, categoryKey: "sabzi" },
    ] as never);
    const categoryRows = await enabledCategories(h.db);
    const planRows = [{ id: planId, publicId: planId, name: "Veg", active: true, foodCategory: "tiffin" }];
    const ctx: CatalogLoadCtx = { categoryRows, allPlanRows: planRows, planRows, targetRows: [[], [], []] };
    const extras = await RESOURCE_HOOKS_D1.dishes!.extras!(h.db, ctx);
    expect(extras.dishNames?.map((d) => d.name)).toContain("Mine");
    expect(extras.dishNames?.map((d) => d.name)).not.toContain("Theirs");
  });
});
