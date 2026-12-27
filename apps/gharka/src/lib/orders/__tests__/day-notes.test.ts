import { expect, test } from "vitest";
import { dayNotes } from "../day-notes";
import type { DeliveryRow, OrderDetail } from "../service";

const day = (id: string, date: string, over: Partial<DeliveryRow> = {}): DeliveryRow => ({ id, date, status: "scheduled", cutoffAt: 1000, makeupFor: null, holidayId: null, holidayName: null, ...over });
const order = (deliveries: DeliveryRow[], status = "active") => ({ status, deliveries }) as OrderDetail;

test("a paused day says where it went, and the added day says what it stands for", () => {
  const paused = day("a", "2026-12-10", { status: "paused" });
  const added = day("b", "2026-12-16", { makeupFor: "a" });
  const o = order([paused, added]);
  expect(dayNotes(o, paused, 0, true)).toEqual(["Moved to Wed 16 Dec."]);
  expect(dayNotes(o, added, 0, true)).toEqual(["Added for Thu 10 Dec."]);
});

test("a closed day names the holiday", () => {
  const closed = day("a", "2026-12-10", { status: "paused", holidayId: "h", holidayName: "Eid" });
  expect(dayNotes(order([closed]), closed, 0, true)).toEqual(["Kitchen closed for Eid.", "A closed day cannot be changed."]);
});

test("a day with no controls says why", () => {
  const d = day("a", "2026-12-10");
  expect(dayNotes(order([d]), d, 2000, true)).toEqual(["The cut-off has passed, so this day can no longer be changed."]);
  expect(dayNotes(order([d], "pending"), d, 0, true)).toEqual(["The order has not started yet."]);
  expect(dayNotes(order([d], "cancelled"), d, 0, true)).toEqual(["The order is cancelled."]);
  expect(dayNotes(order([d]), d, 0, false)).toEqual(["You can view this order but not change it."]);
  expect(dayNotes(order([d]), d, 0, true)).toEqual([]);
});
