export type ReviewReason = "cancelled_paid" | "paid_ne_total" | "partly_refunded" | "refunded_no_ledger";

export const REVIEW_REASON_LABEL: Record<ReviewReason, string> = {
  cancelled_paid: "Cancelled but money kept",
  paid_ne_total: "Paid amount differs from order total",
  partly_refunded: "Partly refunded",
  refunded_no_ledger: "Payment marked refunded with no ledger refund",
};

export type NeedsReviewRow = {
  orderPublicId: string;
  deploymentId: string;
  fullName: string;
  status: string;
  /** Every captured payment on the order, plan and add-on (refunded ones included). */
  paid: number;
  /** pricing_snapshot.total, which already includes applied add-ons. */
  total: number;
  /** For paid_ne_total rows the gap that flagged them: paid (less legacy refunds) minus total, before refunds. Otherwise kept minus total. */
  diff: number;
  /** paid minus ledger refunds (paid basis) minus legacy no-ledger refunds: the money the business still holds. */
  kept: number;
  reasons: ReviewReason[];
};
