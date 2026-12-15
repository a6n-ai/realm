import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { releasedMealWeeks } from "../released-meal-weeks.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

let n = 0;
const tag = () => `${Date.now().toString(36)}${(n += 1)}`;

const env = {
  parseDishDescription: (desc: string | null) => ({ blurb: (desc ?? "").split("\n")[0] ?? "" }),
  dishFactLines: (desc: string | null, fields?: { kcal: number | null }) => (fields?.kcal != null ? [`${fields.kcal} kcal`] : desc ? [desc] : []),
};

describe("released-meal-weeks.d1", () => {
  it("returns released weeks from the week of fromIso with active deduplicated dishes in menu order", async () => {
    const k = tag();
    const fc = `healthy_${k}`;
    await h.db.insert(s.foodCategories).values({ key: fc, name: "Health", template: "healthy", active: true } as never);
    const [plan] = await h.db.insert(s.plans).values({ key: `hp${k}`, name: "High Protein", foodCategory: fc, planType: "healthy" } as never).returning();
    const [c1, c2] = await h.db.insert(s.dishCategories).values([
      { key: `bowl_${k}`, label: "Bowl", enabled: true, sortOrder: 1 },
      { key: `extra_${k}`, label: "Extra", enabled: true, sortOrder: 2 },
    ] as never).returning();
    const [d1, d2, dInactive] = await h.db.insert(s.dishes).values([
      { name: `Bowl A ${k}`, planId: plan!.id, category: c1!.key, description: "Herb chicken", kcalPer100g: 620, active: true, image: { name: "a.webp", fileName: "a.webp", isDirectory: false, size: 1, filePath: "/a", url: "https://cdn.example/a.webp" } },
      { name: `Bowl B ${k}`, planId: plan!.id, category: c2!.key, description: "Salmon", kcalPer100g: 540, active: true },
      { name: `Bowl Off ${k}`, planId: plan!.id, category: c1!.key, active: false },
    ] as never).returning();

    const [past, cur, draft, next] = await h.db.insert(s.menuWeeks).values([
      { weekStart: "2033-01-03", foodCategory: fc, status: "released", orderCutoff: 1000 },
      { weekStart: "2033-01-10", foodCategory: fc, status: "released", orderCutoff: 2000 },
      { weekStart: "2033-01-17", foodCategory: fc, status: "draft", orderCutoff: 3000 },
      { weekStart: "2033-01-24", foodCategory: fc, status: "released", orderCutoff: 4000 },
    ] as never).returning();

    await h.db.insert(s.menuItems).values([
      { menuWeekId: past!.id, dayOfWeek: "mon", categoryId: c1!.id, dishId: d1!.id, position: 0 },
      { menuWeekId: cur!.id, dayOfWeek: "mon", categoryId: c1!.id, dishId: d1!.id, position: 0 },
      // Same dish listed in c2 too should deduplicate, keeping c1's earlier sortOrder.
      { menuWeekId: cur!.id, dayOfWeek: "mon", categoryId: c2!.id, dishId: d1!.id, position: 0 },
      { menuWeekId: cur!.id, dayOfWeek: "mon", categoryId: c2!.id, dishId: d2!.id, position: 1 },
      { menuWeekId: cur!.id, dayOfWeek: "mon", categoryId: c1!.id, dishId: dInactive!.id, position: 2 },
      { menuWeekId: draft!.id, dayOfWeek: "mon", categoryId: c1!.id, dishId: d1!.id, position: 0 },
      { menuWeekId: next!.id, dayOfWeek: "mon", categoryId: c1!.id, dishId: d2!.id, position: 0 },
    ] as never);

    // 2033-01-12 is Wednesday of 2033-01-10 Monday week.
    const res = await releasedMealWeeks(h.db, fc, "2033-01-12", env);
    expect(res.map((w) => w.weekStart)).toEqual(["2033-01-10", "2033-01-24"]);
    expect(res[0]!.dishes).toEqual([
      { publicId: d1!.id, name: `Bowl A ${k}`, planKey: `hp${k}`, photo: "https://cdn.example/a.webp", blurb: "Herb chicken", facts: ["620 kcal"] },
      { publicId: d2!.id, name: `Bowl B ${k}`, planKey: `hp${k}`, photo: null, blurb: "Salmon", facts: ["540 kcal"] },
    ]);
    expect(res[1]!.dishes.map((d) => d.publicId)).toEqual([d2!.id]);
  });
});
