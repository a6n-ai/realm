import { expect, test } from "vitest";
import { orderSummary } from "../summary";
import type { OrderDetail } from "../service";

const day = (date: string, status = "scheduled", holidayId: string | null = null) => ({ id: date, date, status, cutoffAt: 0, makeupFor: null, holidayId });
const order = (over: Partial<OrderDetail>) =>
  ({
    status: "active",
    paymentStatus: "paid",
    totalAed: 540,
    days: 3,
    startDate: "2026-12-09",
    lastDate: "2026-12-12",
    nextDate: "2026-12-11",
    remaining: 2,
    deliveries: [day("2026-12-09"), day("2026-12-10", "paused"), day("2026-12-11"), day("2026-12-12")],
    others: [],
    pauseLimits: { maxPauses: null, maxPauseDays: null, maxPauseStretch: null },
    ...over,
  }) as OrderDetail;
const other = (over: Partial<OrderDetail["others"][number]>) => ({ id: "ord_2", planName: "Lunch", startDate: "2026-12-14", lastDate: "2026-12-20", days: 6, status: "active", paymentStatus: "paid", later: true, ...over });
const money = (paidAed: number, outstandingAed: number) => ({ paidAed, outstandingAed });

const cards = (o: OrderDetail, m: ReturnType<typeof money> | null = money(540, 0), today = "2026-12-10") => orderSummary(o, m, today);
const text = (o: OrderDetail, m?: ReturnType<typeof money> | null, today?: string) => cards(o, m, today).map((s) => [s.label, s.value, s.hint]);

test("a running order shows status, days left, next delivery, hold days and the end", () => {
  expect(text(order({}), money(540, 0), "2026-12-09")).toEqual([
    ["Status", "Active", "Running"],
    ["Days left", "2 / 3", "2 scheduled"],
    ["Next delivery", "11 Dec", "Scheduled"],
    ["Hold days used", "1", "No limit"],
    ["Ends", "12 Dec", "In 3 days · Not renewed"],
  ]);
});

test("money still owed on a running order shows under status", () => {
  expect(text(order({}), money(140, 400), "2026-12-09")[0]).toEqual(["Status", "Active", "AED 400 still due"]);
});

test("an order ending within two days asks about renewal instead", () => {
  expect(text(order({})).at(-1)).toEqual(["Renewed", "Not yet", "Ends 12 Dec · no next plan booked"]);
  expect(text(order({ others: [other({})] })).at(-1)).toEqual(["Renewed", "Yes", "Lunch starts 14 Dec"]);
  expect(text(order({ others: [other({ paymentStatus: "unpaid" })] })).at(-1)).toEqual(["Renewed", "Yes", "Lunch starts 14 Dec · unpaid"]);
  expect(text(order({ others: [other({ status: "cancelled" }), other({ later: false })] })).at(-1)![1]).toBe("Not yet");
});

test("an order that has not started shows the balance, the start and the end", () => {
  expect(text(order({}), money(0, 540), "2026-12-08")).toEqual([
    ["Status", "Active", "Starts 9 Dec"],
    ["Days left", "2 / 3", "2 scheduled"],
    ["Balance due", "AED 540", "AED 0 paid of AED 540"],
    ["Starts", "9 Dec", "In 1 day"],
    ["Ends", "12 Dec", "Planned last delivery"],
  ]);
});

test("a hold limit shows what is left to pause, and kitchen closures do not count", () => {
  const o = order({ pauseLimits: { maxPauses: null, maxPauseDays: 4, maxPauseStretch: null }, deliveries: [day("2026-12-10", "paused"), day("2026-12-11", "paused", "hol_1")] });
  expect(text(o, money(540, 0), "2026-12-09")[3]).toEqual(["Hold days used", "1 / 4", "3 left to pause"]);
});

test("a later plan is named on the end card", () => {
  expect(cards(order({ others: [other({})] }), money(540, 0), "2026-12-09").at(-1)!.hint).toBe("In 3 days · Renewed");
  expect(cards(order({ others: [other({ paymentStatus: "unpaid" })] }), money(540, 0), "2026-12-09").at(-1)!.hint).toBe("In 3 days · Renewed, unpaid");
});

test("a waiting order shows what it waits for, the balance, the start and the end", () => {
  expect(text(order({ status: "pending", awaitsPayment: true, deliveries: [], remaining: 0, lastDate: null }), money(0, 540))).toEqual([
    ["Status", "Pending", "Waiting for payment"],
    ["Days left", "3 / 3", "Not scheduled yet"],
    ["Balance due", "AED 540", "AED 0 paid of AED 540"],
    ["Starts", "9 Dec", "Once the order starts"],
    ["Ends", "—", "Scheduled once the order is active"],
  ]);
});

test("an ended order counts the days delivered", () => {
  expect(text(order({}), money(540, 0), "2026-12-20")).toEqual([
    ["Status", "Ended", "Last delivery 12 Dec"],
    ["Balance due", "AED 0", "AED 540 paid of AED 540"],
    ["Days delivered", "3 / 3", "Before today"],
    ["Ends", "12 Dec", "Not renewed"],
  ]);
});

test("a cancelled order counts only days before today", () => {
  const got = text(order({ status: "cancelled" }), money(100, 0));
  expect(got[0]).toEqual(["Status", "Cancelled", "No more deliveries"]);
  expect(got[2]).toEqual(["Days delivered", "1 / 3", "Before today"]);
});

test("a viewer without payments sees no balance", () => {
  expect(cards(order({}), null, "2026-12-08").map((s) => s.label)).not.toContain("Balance due");
});
