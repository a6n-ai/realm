/** "cash": paid when the food arrives, so staff approval starts it. "prepaid": starts only once paid in full. */
export const PAY_BY = ["cash", "prepaid"] as const;
export type PayBy = (typeof PAY_BY)[number];

/** A pay-first order still waiting for its money. Orders from before the choice was saved (null) are not held. */
export const awaitsPayment = (o: { status: string; payBy: string | null; paymentStatus: string; total: number }) =>
  o.status === "pending" && o.payBy === "prepaid" && o.paymentStatus !== "paid" && o.total > 0;
