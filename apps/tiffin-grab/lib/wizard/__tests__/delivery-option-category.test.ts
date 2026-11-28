import { describe, expect, it, vi } from "vitest";
import { selectableFrequencies, reconcileSelections, type WizardSelections } from "@/lib/wizard/selections";
import { priceCart } from "@/lib/orders/quote";
import { DeliveryOptionCategoryError } from "@/lib/errors";
import type { CatalogSnapshot, ClientCatalogSnapshot } from "@/lib/catalog/types";

vi.mock("@/lib/settings", () => ({ getAppSettings: vi.fn() }));
vi.mock("@/lib/wallet/wallet.service", () => ({ walletService: {} }));
vi.mock("@/lib/wallet/wallet-settings", () => ({}));
vi.mock("@/lib/trial/quote", () => ({ quoteTrial: vi.fn() }));

const frequencies = [
  { publicId: "f1", key: "5_day", name: "Mon-Fri", daysPerWeek: 5, weekdays: ["mon", "tue", "wed", "thu", "fri"], planType: null },
  { publicId: "f2", key: "sunday", name: "Sunday", daysPerWeek: 1, weekdays: ["sun"], planType: "healthy" as const },
];
const plans = [
  { publicId: "p1", key: "veg", name: "Veg", description: null, planType: "tiffin" as const, offeredSlots: [], allowedStartDays: [] },
  { publicId: "p2", key: "health", name: "Health", description: null, planType: "healthy" as const, offeredSlots: [], allowedStartDays: [] },
];
const sel = (planKey: string, frequencyKey = ""): WizardSelections => ({ planKey, mealSizeId: "m", frequencyKey, durationWeeks: 4 } as WizardSelections);
const catalog = { plans, frequencies, mealSizes: [{ publicId: "m", planKey: "veg", allowedDays: null }], durations: [] } as unknown as ClientCatalogSnapshot;

describe("delivery option category", () => {
  it("a Health plan lists only the Sunday option", () => {
    expect(selectableFrequencies(catalog, sel("health")).map((f) => f.key)).toEqual(["sunday"]);
  });

  it("an Indian plan does not list the Sunday option", () => {
    expect(selectableFrequencies(catalog, sel("veg")).map((f) => f.key)).toEqual(["5_day"]);
  });

  it("reconcile clears an option from the other category", () => {
    expect(reconcileSelections(catalog, sel("veg", "sunday")).frequencyKey).toBe("");
    expect(reconcileSelections(catalog, sel("veg", "5_day")).frequencyKey).toBe("5_day");
  });

  it("quote rejects a mismatched option", async () => {
    const snapshot = { plans, frequencies, mealSizes: [{ publicId: "m", planKey: "veg", trial: false }] } as unknown as CatalogSnapshot;
    await expect(priceCart(snapshot, sel("veg", "sunday") as never)).rejects.toBeInstanceOf(DeliveryOptionCategoryError);
  });
});
