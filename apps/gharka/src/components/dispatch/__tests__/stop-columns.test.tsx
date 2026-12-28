import { expect, test } from "vitest";
import { savedColumns } from "../../page/column-picker";
import { DELIVERY_COLUMN_IDS, type NumberedStop, STOP_COLUMN_IDS, STOP_COLUMNS, stopRows } from "../stop-columns";

const stop: NumberedStop = {
  n: 3, deliveryId: "dlv_a", orderId: "ord_a", customerName: "Asha", phone: null, planName: "Balanced", meals: "lunch", address: "Villa 1", area: "Al Barsha", emirate: "Dubai",
  instructions: null, notes: null, dietary: "No nuts", sizeName: "Medium", deliverySlot: "07:00-09:00", makeup: false,
  items: [{ label: "Lunch", code: "D01", dish: "Dal", grams: 100 }, { label: "Lunch", code: "D02", dish: "Rice", grams: 80 }],
};

test("the delivery columns are the ones shown until staff choose", () => {
  const shown = savedColumns(null, STOP_COLUMN_IDS, DELIVERY_COLUMN_IDS);
  expect(STOP_COLUMNS.filter((c) => shown.includes(c.id)).every((c) => c.group === "Delivery")).toBe(true);
  expect(shown).toEqual(STOP_COLUMNS.filter((c) => c.group === "Delivery").map((c) => c.id));
});

test("a saved choice keeps the table's order, drops unknown columns, and survives bad storage", () => {
  expect(savedColumns('["meals","customer","gone"]', STOP_COLUMN_IDS, DELIVERY_COLUMN_IDS)).toEqual(["customer", "meals"]);
  expect(savedColumns("[]", STOP_COLUMN_IDS, DELIVERY_COLUMN_IDS)).toEqual([]);
  expect(savedColumns("{oops", STOP_COLUMN_IDS, DELIVERY_COLUMN_IDS)).toBe(DELIVERY_COLUMN_IDS);
});

test("the sheet holds the stop number and only the chosen columns", () => {
  const pick = (...ids: string[]) => STOP_COLUMNS.filter((c) => ids.includes(c.id));
  expect(stopRows([stop], pick("customer", "phone", "area", "types", "meals"))).toEqual([
    { Stop: 3, Customer: "Asha", Phone: "", Area: "Al Barsha, Dubai", "Meal types": "2x Lunch", Meals: "Lunch: D01 Dal (100 g); Lunch: D02 Rice (80 g)" },
  ]);
});
