// @vitest-db
// Characterization: an Indian `days` order must price, store and trial exactly as it did before the meal path.
// Expected values are literals from the first run on unchanged code. Never derive them from the code under test.
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, like } from "drizzle-orm";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => null }));

const { db } = await import("@/db/client");
const { deleteNonSystemUsers, ensureSystemUser } = await import("@/db/test-helpers");
const { deliveries, discounts, ledgerEntries, mealSizes, orderActivities, orders, payments, trialSettings } = await import("@/db/schema");
const { createOrder } = await import("../create-order");
const { priceCart } = await import("../quote");
const { loadCatalogSnapshot, invalidateCatalogSnapshot } = await import("@/lib/catalog/load");
const { setTrialSettings } = await import("@/lib/trial/trial-settings.service");

async function reset() {
  await db.delete(discounts).where(like(discounts.key, "baseline_%"));
  await db.update(mealSizes).set({ trial: false }).where(eq(mealSizes.key, "small_thali"));
  await db.delete(trialSettings);
  await invalidateCatalogSnapshot();
  await db.delete(deliveries);
  await db.delete(ledgerEntries);
  await db.delete(orderActivities);
  await db.delete(payments);
  await db.delete(orders);
  await deleteNonSystemUsers();
}

// Always a Monday: the trial snapshot names its eating days, and nextWeekday of the run day moved them (a Monday-UTC run broke it).
const startDate = () => {
  const d = new Date(Date.now() + 7 * 86_400_000);
  d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7));
  return d.toISOString().slice(0, 10);
};
const contact = (n: string) => ({ email: `baseline-${n}@test.invalid`, fullName: "Baseline", phone: "+16475550990", addressLine: "1 St", city: "Toronto", postalCode: "M5V 2T6" });

async function selections(over: Record<string, unknown> = {}) {
  const snap = await loadCatalogSnapshot();
  const size = snap.mealSizes.find((m) => m.key === "small_thali")!;
  return {
    snap,
    sel: {
      mealSizeId: size.publicId, frequencyKey: "5_day", eatingDays: ["mon", "tue", "wed", "thu", "fri"], persons: 1, mealSlots: ["lunch"],
      includeSaturday: false, includeSunday: false, durationWeeks: 4, startDate: startDate(), ...over,
    } as never,
  };
}

describe("Indian days orders are unchanged by the meal path", () => {
  beforeEach(async () => {
    await reset();
    await ensureSystemUser();
  });
  afterAll(reset);

  it("a 4-week Mon-Fri small thali prices and stores as today", async () => {
    const { snap, sel } = await selections();
    const { base, catalog } = await priceCart(snap, sel);
    expect(base.lineItems[0]!.label).toMatchInlineSnapshot(`"Tiffins (20 × $9.00)"`);
    expect(base.adjustments.map((a) => [a.label, a.amount])).toMatchInlineSnapshot(`[]`);
    expect({ subtotal: base.subtotal, total: base.total, tiffinCount: base.tiffinCount, deliveryCount: catalog.deliveryCount }).toMatchInlineSnapshot(`
      {
        "deliveryCount": 20,
        "subtotal": 180,
        "tiffinCount": 20,
        "total": 180,
      }
    `);
    const { publicId } = await createOrder({ planKey: "veg", selections: sel, contact: contact("a") } as never, {});
    const [row] = await db.select().from(orders).where(eq(orders.publicId, publicId));
    expect({ ordering: row!.ordering, unitsPerDelivery: row!.unitsPerDelivery, draftDishPicks: row!.draftDishPicks, tiffinCount: row!.tiffinCount, eatingDays: row!.eatingDays, persons: row!.persons }).toMatchInlineSnapshot(`
      {
        "draftDishPicks": null,
        "eatingDays": [
          "mon",
          "tue",
          "wed",
          "thu",
          "fri",
        ],
        "ordering": "days",
        "persons": 1,
        "tiffinCount": 20,
        "unitsPerDelivery": null,
      }
    `);
  });

  it("an MWF plan with a delivery tier and a duration tier resolves the same discount lines", async () => {
    await db.insert(discounts).values([
      { key: "baseline_mwf3", name: "Baseline MWF", kind: "delivery", percent: "5", minEatingDays: 3 },
      { key: "baseline_4wk", name: "Baseline 4 weeks", kind: "duration", percent: "4", minWeeks: 4 },
    ] as never);
    await invalidateCatalogSnapshot();
    const { snap, sel } = await selections({ frequencyKey: "mwf", eatingDays: ["mon", "wed", "fri"] });
    const { base } = await priceCart(snap, sel);
    expect(base.adjustments.map((a) => [a.label, a.amount])).toMatchInlineSnapshot(`
      [
        [
          "Delivery schedule discount - 3 Days/Wk Alternate (MWF) (10%)",
          10.8,
        ],
        [
          "Baseline MWF (5%)",
          5.4,
        ],
        [
          "Baseline 4 weeks (4%)",
          4.32,
        ],
      ]
    `);
    expect({ subtotal: base.subtotal, total: base.total, tiffinCount: base.tiffinCount }).toMatchInlineSnapshot(`
      {
        "subtotal": 108,
        "tiffinCount": 12,
        "total": 87.48,
      }
    `);
  });

  it("an Indian trial prices and stores as today, and refuses too many days", async () => {
    await db.update(mealSizes).set({ trial: true }).where(eq(mealSizes.key, "small_thali"));
    await setTrialSettings({ frequencyKey: "5_day", maxDays: 3 }, null);
    await invalidateCatalogSnapshot();
    const { snap, sel } = await selections({ trialDays: 2, eatingDays: undefined, durationWeeks: 1 });
    const { base, trial } = await priceCart(snap, sel);
    expect({ length: trial!.length, frequencyKey: trial!.frequencyKey, eatingDays: trial!.eatingDays, dates: trial!.dates.length }).toMatchInlineSnapshot(`
      {
        "dates": 2,
        "eatingDays": [
          "mon",
          "tue",
        ],
        "frequencyKey": "5_day",
        "length": 2,
      }
    `);
    expect({ subtotal: base.subtotal, total: base.total, tiffinCount: base.tiffinCount, lines: base.lineItems.map((l) => [l.label, l.amount]) }).toMatchInlineSnapshot(`
      {
        "lines": [
          [
            "Tiffins (2 × $9.00)",
            18,
          ],
        ],
        "subtotal": 18,
        "tiffinCount": 2,
        "total": 18,
      }
    `);
    const { publicId } = await createOrder({ planKey: "veg", selections: sel, contact: contact("t") } as never, {});
    const [row] = await db.select().from(orders).where(eq(orders.publicId, publicId));
    expect({ ordering: row!.ordering, unitsPerDelivery: row!.unitsPerDelivery, trialLength: row!.trialLength, tiffinCount: row!.tiffinCount, eatingDays: row!.eatingDays }).toMatchInlineSnapshot(`
      {
        "eatingDays": [
          "mon",
          "tue",
        ],
        "ordering": "days",
        "tiffinCount": 2,
        "trialLength": 2,
        "unitsPerDelivery": null,
      }
    `);
    const tooMany = await selections({ trialDays: 9, eatingDays: undefined, durationWeeks: 1 });
    await expect(priceCart(tooMany.snap, tooMany.sel)).rejects.toThrowErrorMatchingInlineSnapshot(`[ValidationError: Choose 1 to 3 days]`);
  });

  it("the deal table for every tiffin option is unchanged", async () => {
    const deals = (await loadCatalogSnapshot()).deals!;
    // Week counts only: a custom duration package has a generated id as its key.
    const weeks = Object.fromEntries(Object.entries(deals.options).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).filter(([w]) => Number(w) <= 52))]));
    expect({ durationSavings: deals.durationSavings, options: weeks }).toMatchInlineSnapshot(`
      {
        "durationSavings": {
          "5_day": {},
          "mwf": {},
        },
        "options": {
          "5_day": {
            "1": {
              "includes": [],
              "pct": 0,
            },
            "12": {
              "includes": [],
              "pct": 0,
            },
            "2": {
              "includes": [],
              "pct": 0,
            },
            "4": {
              "includes": [],
              "pct": 0,
            },
            "8": {
              "includes": [],
              "pct": 0,
            },
          },
          "mwf": {
            "1": {
              "includes": [
                {
                  "name": "Delivery schedule discount - 3 Days/Wk Alternate (MWF)",
                  "percent": 10,
                },
              ],
              "pct": 10,
            },
            "12": {
              "includes": [
                {
                  "name": "Delivery schedule discount - 3 Days/Wk Alternate (MWF)",
                  "percent": 10,
                },
              ],
              "pct": 10,
            },
            "2": {
              "includes": [
                {
                  "name": "Delivery schedule discount - 3 Days/Wk Alternate (MWF)",
                  "percent": 10,
                },
              ],
              "pct": 10,
            },
            "4": {
              "includes": [
                {
                  "name": "Delivery schedule discount - 3 Days/Wk Alternate (MWF)",
                  "percent": 10,
                },
              ],
              "pct": 10,
            },
            "8": {
              "includes": [
                {
                  "name": "Delivery schedule discount - 3 Days/Wk Alternate (MWF)",
                  "percent": 10,
                },
              ],
              "pct": 10,
            },
          },
        },
      }
    `);
  });
});
