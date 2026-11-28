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
  { publicId: "f1", key: "5_day", name: "Mon-Fri", daysPerWeek: 5, weekdays: ["mon", "tue", "wed", "thu", "fri"], foodCategory: "tiffin" },
  { publicId: "f2", key: "sunday", name: "Sunday", daysPerWeek: 1, weekdays: ["sun"], foodCategory: "healthy" },
  { publicId: "f3", key: "jain_5", name: "Jain Mon-Fri", daysPerWeek: 5, weekdays: ["mon", "tue", "wed", "thu", "fri"], foodCategory: "jain" },
];
const plans = [
  { publicId: "p1", key: "veg", name: "Veg", description: null, planType: "tiffin" as const, foodCategory: "tiffin", offeredSlots: [], allowedStartDays: [] },
  { publicId: "p2", key: "health", name: "Health", description: null, planType: "healthy" as const, foodCategory: "healthy", offeredSlots: [], allowedStartDays: [] },
  { publicId: "p3", key: "jain_plan", name: "Jain", description: null, planType: "tiffin" as const, foodCategory: "jain", offeredSlots: [], allowedStartDays: [] },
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

  it("a third category (Jain, Indian template) lists only its own options", () => {
    expect(selectableFrequencies(catalog, sel("jain_plan")).map((f) => f.key)).toEqual(["jain_5"]);
    expect(selectableFrequencies(catalog, sel("veg")).map((f) => f.key)).toEqual(["5_day"]);
  });

  it("quote rejects an Indian option on a Jain plan, though both share a template", async () => {
    const snapshot = { plans, frequencies, mealSizes: [{ publicId: "m", planKey: "jain_plan", trial: false }] } as unknown as CatalogSnapshot;
    await expect(priceCart(snapshot, sel("jain_plan", "5_day") as never)).rejects.toBeInstanceOf(DeliveryOptionCategoryError);
  });

  it("quote rejects a mismatched option", async () => {
    const snapshot = { plans, frequencies, mealSizes: [{ publicId: "m", planKey: "veg", trial: false }] } as unknown as CatalogSnapshot;
    await expect(priceCart(snapshot, sel("veg", "sunday") as never)).rejects.toBeInstanceOf(DeliveryOptionCategoryError);
  });
});
