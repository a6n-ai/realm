import { z } from "zod";

export const MANUAL_METHODS = ["cash", "bank_transfer", "card_terminal"] as const;
export const PAYMENT_METHODS = ["stripe", "wallet", ...MANUAL_METHODS] as const;
export const PAYMENT_TABS = ["all", "pending", "paid", "refunded"] as const;
export type PaymentTab = (typeof PAYMENT_TABS)[number];

// AED with at most two decimals; the service converts to fils.
const aed = z.coerce.number().positive().max(100_000).multipleOf(0.01);
const optionalText = (max: number) => z.string().trim().max(max).transform((v) => v || undefined).optional();

export const recordPaymentSchema = z.object({
  orderId: z.string().min(1),
  method: z.enum(MANUAL_METHODS),
  amountAed: aed,
  reference: optionalText(128),
  note: optionalText(500),
});
export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;

// No amount: the link is for whatever is still owed.
export const stripeLinkSchema = z.object({ orderId: z.string().min(1) });
export const paymentIdSchema = z.object({ id: z.string().min(1) });
export const refundSchema = z.object({ id: z.string().min(1), amountAed: aed, note: optionalText(500) });
export type RefundInput = z.infer<typeof refundSchema>;

export const paymentListSchema = z.object({
  tab: z.enum(PAYMENT_TABS).default("all"),
  q: z.string().trim().max(100).optional(),
  method: z.enum(PAYMENT_METHODS).optional().catch(undefined),
  page: z.coerce.number().int().min(1).default(1),
});
export type PaymentListInput = z.infer<typeof paymentListSchema>;

export const referenceSchema = z.object({ id: z.string().min(1).max(64), reference: z.string().trim().max(128).transform((v) => v || null) });
export const codSchema = z.object({ enabled: z.boolean() });
export const cardApprovalSchema = z.object({ enabled: z.boolean() });

export const connectStripeSchema = z.object({
  secretKey: z.string().trim().min(10).max(255),
  publishableKey: z.string().trim().min(10).max(255),
});
