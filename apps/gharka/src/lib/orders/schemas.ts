import { z } from "zod";

export const TIERS = ["S", "M", "L"] as const;
export const ORDER_TABS = ["active", "pending", "upcoming", "ended", "cancelled", "all"] as const;
export type OrderTab = (typeof ORDER_TABS)[number];
export const PAYMENT_STATUSES = ["unpaid", "partial", "paid", "refunded"] as const;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const createOrderSchema = z.object({
  customerId: z.string().min(1),
  // Plan, portion, meals and price all come from the meal size on the server.
  mealSizeId: z.string().min(1).max(64),
  // Meal time keys.
  meals: z.array(z.string().min(1).max(32)).max(12),
  // Which weekdays it delivers; required once the kitchen has an active frequency.
  frequencyId: z.string().min(1).max(64).optional(),
  // A trial is 3; two months is 52. Staff may sell any length in between.
  days: z.coerce.number().int().min(1).max(312),
  startDate: isoDate,
  addressId: z.string().min(1).optional(),
  // Set when the order converts a lead; the lead is marked converted with it.
  inquiryId: z.string().min(1).optional(),
  notes: z.string().trim().max(2000).transform((v) => v || undefined).optional(),
  // Spend as many of the customer's coins as the kitchen allows; absent means no.
  useCoins: z.boolean().optional(),
});
export type CreateOrderInput = z.infer<typeof createOrderSchema>;

export const orderListSchema = z.object({
  tab: z.enum(ORDER_TABS).default("active"),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  customerId: z.string().optional(),
  plan: z.string().max(64).optional().catch(undefined),
  payment: z.enum(PAYMENT_STATUSES).optional().catch(undefined),
});
export type OrderListInput = z.infer<typeof orderListSchema>;

export const orderIdSchema = z.object({ id: z.string().min(1) });
export const dayActionSchema = z.object({ orderId: z.string().min(1), date: isoDate });
