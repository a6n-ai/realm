import { expect, test } from "vitest";
import { orderSummary } from "../summary";
import type { OrderDetail } from "../service";

const day = (date: string, status = "scheduled") => ({ id: date, date, status, cutoffAt: 0, makeupFor: null, holidayId: null });
const order = (over: Partial<OrderDetail>) =>
  ({
    status: "active",
    days: 3,
    startDate: "2026-12-09",
    lastDate: "2026-12-12",
    nextDate: "2026-12-11",
    remaining: 2,
    deliveries: [day("2026-12-09"), day("2026-12-10", "paused"), day("2026-12-11"), day("2026-12-12")],
    ...over,
  }) as OrderDetail;

const values = (o: OrderDetail, owed: number | null, today = "2026-12-10") => orderSummary(o, owed, today).map((s) => [s.label, s.value]);

test("a waiting order shows what is owed, the first delivery and the days bought", () => {
  expect(values(order({ status: "pending", deliveries: [] }), 540)).toEqual([["Amount owed", "AED 540"], ["First delivery", "9 Dec"], ["Days", 3]]);
});

test("a running order shows days left, the next delivery, pauses and the end", () => {
  expect(values(order({}), 0)).toEqual([["Amount owed", "AED 0"], ["Days left", 2], ["Next delivery", "11 Dec"], ["Paused days", 1], ["Ends", "12 Dec"]]);
});

test("an ended order counts the days delivered", () => {
  expect(values(order({}), 0, "2026-12-20")).toEqual([["Amount owed", "AED 0"], ["Days delivered", 3], ["Ends", "12 Dec"]]);
});

test("a cancelled order counts only days before today", () => {
  expect(values(order({ status: "cancelled" }), 0)).toEqual([["Amount owed", "AED 0"], ["Days delivered", 1], ["Ends", "12 Dec"]]);
});

test("a viewer without payments sees no amount", () => {
  expect(values(order({}), null)[0]).toEqual(["Days left", 2]);
});
