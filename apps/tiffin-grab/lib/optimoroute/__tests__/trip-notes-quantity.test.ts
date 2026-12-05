import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { addDaysIso } from "@foundry/commons/util/dates";
import { loadDayDeliveries } from "@/lib/deliveries/day-deliveries";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));
vi.mock("@/lib/menu/meal-picks.service", async (orig) => {
  const real = await orig<typeof import("@/lib/menu/meal-picks.service")>();
  return { ...real, readMealCounts: vi.fn(real.readMealCounts) };
});
const { readMealCounts } = await import("@/lib/menu/meal-picks.service");
const { loadTripDetails } = await import("../trip-notes");
const { paidDayDelivery, paidMealDelivery, resetQuantity, startSunday } = await import("../../menu/__tests__/quantity-fixtures");

const S = startSunday();

describe("stop notes for a meal delivery", () => {
  beforeEach(async () => {
    await resetQuantity();
    vi.mocked(readMealCounts).mockClear();
  });
  afterAll(resetQuantity);

  it("lists each dish with its meal count", async () => {
    const { delivery } = await paidMealDelivery();
    const details = await loadTripDetails(await loadDayDeliveries(S));
    expect(details.get(delivery.id)).toMatchObject({ coverage: "7 meals", extraTiffins: 0, dishLines: ["Fx Meal 0 x3", "Fx Meal 1 x1", "Fx Meal 2 x1", "Fx Meal 3 x1", "Fx Meal 4 x1"] });
  });

  it("still says how many meals when there is no menu", async () => {
    const { delivery } = await paidMealDelivery({ released: false });
    const details = await loadTripDetails(await loadDayDeliveries(S));
    expect(details.get(delivery.id)).toMatchObject({ coverage: "7 meals", dishLines: [] });
  });

  it("leaves a day delivery on the same date as it was", async () => {
    const day = await paidDayDelivery(S, { tiffinUnits: 2, coversDates: [S, addDaysIso(S, 1)] });
    const { delivery } = await paidMealDelivery();
    const rows = await loadDayDeliveries(S);
    const dayRow = rows.find((r) => r.order.id === day.id)!;
    const alone = (await loadTripDetails([dayRow])).get(dayRow.delivery.id)!;
    vi.mocked(readMealCounts).mockClear();
    const together = (await loadTripDetails(rows)).get(dayRow.delivery.id)!;
    expect(alone.coverage).toContain("2 tiffins");
    expect({ coverage: together.coverage, dishLines: together.dishLines }).toEqual({ coverage: alone.coverage, dishLines: alone.dishLines });
    expect(vi.mocked(readMealCounts).mock.calls).toEqual([[[delivery.id]]]);
  });
});
