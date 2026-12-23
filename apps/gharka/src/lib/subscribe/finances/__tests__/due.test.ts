import { expect, test } from "vitest";
import { showsPayment } from "../due";
import type { Bill, Transaction } from "../service";

const bill = (over: Partial<Bill>) => ({ id: "ord_1", status: "active", totalAed: 100, paidAed: 0, ...over }) as Bill;
const refund = [{ orderId: "ord_1", kind: "refund" }] as Transaction[];

test("an approved plan keeps the payment card until the money is in", () => {
  expect(showsPayment(bill({}), [])).toBe(true);
  expect(showsPayment(bill({ paidAed: 40 }), [])).toBe(true);
  expect(showsPayment(bill({ status: "completed" }), [])).toBe(true);
  expect(showsPayment(bill({ paidAed: 100 }), [])).toBe(false);
});

test("a waiting plan always shows it; a cancelled or refunded one does not ask for money", () => {
  expect(showsPayment(bill({ status: "pending", paidAed: 100 }), [])).toBe(true);
  expect(showsPayment(bill({ status: "cancelled" }), [])).toBe(false);
  expect(showsPayment(bill({ paidAed: 40 }), refund)).toBe(false);
});
