import { expect, test, vi } from "vitest";
import { chargeOrder } from "../charge-order";

const paid = () => vi.fn(async () => ({ kind: "paid" as const }));

test("charges the order it saved", async () => {
  const charge = paid();
  expect(await chargeOrder({ save: async () => ({ id: "ord_1", dueAed: 320 }), shownAed: 320, charge })).toEqual({ kind: "paid" });
  expect(charge).toHaveBeenCalledWith("ord_1");
});

test("a refused order is never charged, and says why", async () => {
  const charge = paid();
  expect(await chargeOrder({ save: async () => "Too late to start on that date.", shownAed: 320, charge })).toEqual({ kind: "failed", message: "Too late to start on that date." });
  expect(charge).not.toHaveBeenCalled();
});

test("a total the customer has not seen is shown, not charged", async () => {
  const charge = paid();
  const res = await chargeOrder({ save: async () => ({ id: "ord_1", dueAed: 350 }), shownAed: 320, charge });
  expect(res).toMatchObject({ kind: "failed", message: expect.stringContaining("350") });
  expect(charge).not.toHaveBeenCalled();
});
