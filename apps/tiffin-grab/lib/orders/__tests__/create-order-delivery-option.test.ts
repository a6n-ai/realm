import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { nextWeekday } from "@foundry/commons";
import { db } from "@/db/client";
import { deleteNonSystemUsers, ensureSystemUser } from "@/db/test-helpers";
import { inquiries, inquiryActivities, ledgerEntries, orders, payments } from "@/db/schema";
import { DeliveryOptionCategoryError } from "@/lib/errors";

vi.mock("@/lib/auth/session", () => ({ getSession: async () => null }));

// The snapshot is cached across calls, so the test injects the mismatch instead of editing the DB row.
vi.mock("@/lib/catalog/load", async (orig) => {
  const actual = await orig<typeof import("@/lib/catalog/load")>();
  return {
    ...actual,
    loadCatalogSnapshot: async () => {
      const snap = await actual.loadCatalogSnapshot();
      return {
        ...snap,
        frequencies: snap.frequencies.map((f) => (f.key === "5_day" ? { ...f, planType: "healthy" as const } : f)),
        plans: snap.plans.map((p) => ({ ...p, planType: "tiffin" as const })),
      };
    },
  };
});

const { createOrder } = await import("../create-order");
const { loadCatalogSnapshot } = await import("@/lib/catalog/load");

async function reset() {
  await db.delete(ledgerEntries);
  await db.delete(inquiryActivities);
  await db.delete(inquiries);
  await db.delete(payments);
  await db.delete(orders);
  await deleteNonSystemUsers();
}

describe("createOrder delivery option category", () => {
  beforeEach(async () => {
    await reset();
    await ensureSystemUser();
  });
  afterAll(reset);

  it("rejects an option from the other category", async () => {
    const snap = await loadCatalogSnapshot();
    const start = nextWeekday(new Date(Date.now() + 7 * 86_400_000)).toISOString().slice(0, 10);
    const input = {
      planKey: snap.plans[0].key,
      selections: { mealSizeId: snap.mealSizes[0].publicId, frequencyKey: "5_day", persons: 1, mealSlots: ["lunch" as const], includeSaturday: false, includeSunday: false, durationWeeks: 1, startDate: start },
      contact: { email: `cat-${Math.random().toString(36).slice(2)}@test.invalid`, fullName: "Web Buyer", phone: "+16475551499", addressLine: "1 St", city: "Toronto", postalCode: "M5V 2T6" },
    };
    await expect(createOrder(input as never, {})).rejects.toBeInstanceOf(DeliveryOptionCategoryError);
  });
});
