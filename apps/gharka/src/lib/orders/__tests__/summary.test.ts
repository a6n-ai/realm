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

test("a running order shows status, balance, days left, next delivery, hold days and the end", () => {
  expect(text(order({}))).toEqual([
    ["Status", "Active", "Running"],
    ["Balance due", "AED 0", "AED 540 paid of AED 540"],
    ["Days left", "2 / 3", "2 scheduled"],
    ["Next delivery", "11 Dec", "Scheduled"],
    ["Hold days used", "1", "No limit"],
    ["Ends", "12 Dec", "In 2 days · Not renewed"],
  ]);
});

test("a hold limit shows what is left to pause, and kitchen closures do not count", () => {
  const o = order({ pauseLimits: { maxPauses: null, maxPauseDays: 4, maxPauseStretch: null }, deliveries: [day("2026-12-10", "paused"), day("2026-12-11", "paused", "hol_1")] });
  expect(text(o)[4]).toEqual(["Hold days used", "1 / 4", "3 left to pause"]);
});

test("a later plan makes it renewed, an unpaid one says so, a cancelled or earlier one does not", () => {
  expect(cards(order({ others: [other({})] })).at(-1)!.hint).toBe("In 2 days · Renewed");
  expect(cards(order({ others: [other({ paymentStatus: "unpaid" })] })).at(-1)!.hint).toBe("In 2 days · Renewed, unpaid");
  expect(cards(order({ others: [other({ status: "cancelled" }), other({ later: false })] })).at(-1)!.hint).toBe("In 2 days · Not renewed");
});

test("a waiting order shows what it waits for, the balance, the first delivery and the days bought", () => {
  expect(text(order({ status: "pending", awaitsPayment: true, deliveries: [] }), money(0, 540))).toEqual([
    ["Status", "Pending", "Waiting for payment"],
    ["Balance due", "AED 540", "AED 0 paid of AED 540"],
    ["First delivery", "9 Dec", "Once the order starts"],
    ["Days", "3", "Bought"],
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
  expect(cards(order({}), null).map((s) => s.label)).not.toContain("Balance due");
});
