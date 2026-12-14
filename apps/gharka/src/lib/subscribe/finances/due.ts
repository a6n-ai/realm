import type { Bill, Transaction } from "./service";

/** Whether a plan's page shows what it costs: always while it waits for approval, then until the money is in. */
export function showsPayment(bill: Bill, transactions: Transaction[]): boolean {
  if (bill.status === "pending") return true;
  // After a refund the gap is money handed back, not money the customer owes.
  if (bill.status === "cancelled" || transactions.some((t) => t.orderId === bill.id && t.kind === "refund")) return false;
  return bill.paidAed < bill.totalAed;
}
