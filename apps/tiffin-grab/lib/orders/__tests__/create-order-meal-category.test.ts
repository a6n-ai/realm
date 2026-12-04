import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { nextWeekday } from "@foundry/commons";
import { db } from "@/db/client";
import { deleteNonSystemUsers, ensureSystemUser } from "@/db/test-helpers";
import { deliveries, inquiries, inquiryActivities, ledgerEntries, orderActivities, orders, payments } from "@/db/schema";

vi.mock("@/lib/auth/session", () => ({ getSession: async () => null }));

// Seeded plans are all `tiffin`. The snapshot is cached, so a test moves one plan to another category here.
const moved = vi.hoisted(() => ({ planKey: null as string | null }));
vi.mock("@/lib/catalog/load", async (orig) => {
  const actual = await orig<typeof import("@/lib/catalog/load")>();
  return {
    ...actual,
    loadCatalogSnapshot: async () => {
      const snap = await actual.loadCatalogSnapshot();
      return { ...snap, plans: snap.plans.map((p) => (p.key === moved.planKey ? { ...p, foodCategory: "healthy" } : p)) };
    },
  };
});

const { createOrder } = await import("../create-order");
const { loadCatalogSnapshot } = await import("@/lib/catalog/load");

async function reset() {
  await db.delete(deliveries);
  await db.delete(ledgerEntries);
  await db.delete(orderActivities);
  await db.delete(inquiryActivities);
  await db.delete(inquiries);
  await db.delete(payments);
  await db.delete(orders);
  await deleteNonSystemUsers();
}

async function order(planKey: string, phone: string) {
  const snap = await loadCatalogSnapshot();
  const vegSize = snap.mealSizes.find((m) => m.key === "small_thali");
  if (!vegSize) throw new Error("small_thali not seeded");
  const startDate = nextWeekday(new Date(Date.now() + 7 * 86_400_000)).toISOString().slice(0, 10);
  return createOrder({
    planKey,
    selections: { mealSizeId: vegSize.publicId, frequencyKey: "5_day", persons: 1, mealSlots: ["lunch"], includeSaturday: false, includeSunday: false, durationWeeks: 1, startDate },
    contact: { email: `meal-cat-${phone.slice(-4)}@test.invalid`, fullName: "Web Buyer", phone, addressLine: "1 St", city: "Toronto", postalCode: "M5V 2T6" },
  } as never, {});
}

describe("createOrder meal size food category", () => {
  beforeEach(async () => {
    moved.planKey = null;
    await reset();
    await ensureSystemUser();
  });
  afterAll(reset);

  it("rejects a Health plan with an Indian meal size", async () => {
    moved.planKey = "non-veg";
    await expect(order("non-veg", "+16475550911")).rejects.toThrow("This meal size isn't part of that plan");
  });

  it("accepts a plan with its own meal size", async () => {
    await expect(order("veg", "+16475550912")).resolves.toHaveProperty("publicId");
  });

  it("accepts another plan's meal size in the same food category", async () => {
    await expect(order("non-veg", "+16475550913")).resolves.toHaveProperty("publicId");
  });
});
