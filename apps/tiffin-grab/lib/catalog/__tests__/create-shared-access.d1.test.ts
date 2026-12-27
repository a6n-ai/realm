import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import * as cat from "../catalog.service.d1";

type Visible = Parameters<typeof cat.createPlan>[1];
type Values = Record<string, unknown>;

let h: Awaited<ReturnType<typeof openD1>>;
let planId: string;

beforeAll(async () => {
  h = await openD1();
  planId = (await cat.createPlan(h.db, "all", { key: "veg", name: "Veg", foodCategory: "tiffin", allowedStartDays: ["mon"] })).id;
  const [sabzi] = await h.db.insert(s.dishCategories).values({ key: "sabzi", label: "Sabzi", enabled: true } as never).returning();
  await h.db.insert(s.categoryPlans).values({ categoryId: sabzi!.id, planId } as never);
});
afterAll(async () => { await h.close(); });

const CASES = [
  { name: "plan", table: s.plans, create: cat.createPlan, values: () => ({ key: "new", name: "New", foodCategory: "tiffin", allowedStartDays: ["mon"] }) },
  { name: "delivery option", table: s.deliveryFrequencies, create: cat.createDeliveryFrequency, values: () => ({ key: "mw", name: "Mon-Wed", foodCategory: "tiffin", weekdays: ["mon", "wed"], daysPerWeek: 2 }) },
  { name: "plan length", table: s.durationPackages, create: cat.createDurationPackage, values: () => ({ name: "4 weeks", weeks: 4 }) },
  { name: "food category", table: s.foodCategories, create: cat.createFoodCategory, values: () => ({ key: "salads", name: "Salads", template: "healthy", minUnitsPerWeek: 3, maxUnitsPerWeek: 10 }) },
  { name: "meal style", table: s.mealStyles, create: cat.createMealStyle, values: () => ({ key: "bowls", name: "Bowls", deliveryDays: ["sun"] }) },
  { name: "meal size", table: s.mealSizes, create: cat.createMealSize, values: () => ({ key: "std", name: "Standard", tier: "medium", planId, kcalMin: 1, kcalMax: 2, basePrice: "10", items: [{ category: "sabzi", planId, tuAmount: "1", role: "main" }] }) },
  { name: "add-on", table: s.addons, create: cat.createAddon, values: () => ({ key: "extra", name: "Extra", category: "sabzi", planId: "veg", tuAmount: 1, pricePerTiffin: 2.5, maxQty: 3 }) },
  { name: "cost rate", table: s.categoryCostRates, create: cat.createCostRate, values: () => ({ category: "sabzi", planId: "veg", tu: 1, costBase: 1, costPerTu: 1 }) },
  { name: "discount", table: s.discounts, create: (db: typeof h.db, v: Visible, x: Values) => cat.createDiscount(db, v, x, "UTC"), values: () => ({ name: "Deal", kind: "duration", foodCategory: "tiffin", percent: 10 }) },
];

// Catalog rows are shared by every client: only staff who see all clients may add one.
describe.each(CASES)("creating a $name", ({ table, create, values }) => {
  const count = async () => (await h.db.select().from(table as typeof s.plans)).length;
  const add = (visible: Visible) => create(h.db as never, visible as never, { ...values(), organizationId: "org_a" });

  it("is refused for one client's staff, even naming their own client, and saves nothing", async () => {
    const before = await count();
    await expect(add(["org_a"])).rejects.toThrow("Catalog item not found");
    expect(await count()).toBe(before);
  });

  it("works for staff who see all clients, and the row stays shared", async () => {
    const before = await count();
    expect(await add("all")).toMatchObject({ organizationId: null });
    expect(await count()).toBe(before + 1);
  });
});
