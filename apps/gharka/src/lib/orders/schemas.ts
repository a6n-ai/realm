import { z } from "zod";
import { typedCode } from "../coupons/schemas";
import { WEEKDAY_CODES } from "../rules";
import { PAY_BY } from "./pay-by";

export const ORDER_TABS = ["active", "pending", "upcoming", "ended", "cancelled", "lookout", "all"] as const;
export type OrderTab = (typeof ORDER_TABS)[number];
export const PAYMENT_STATUSES = ["unpaid", "partial", "paid", "refunded"] as const;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const createOrderSchema = z.object({
  customerId: z.string().min(1),
  // Plan, portion, meals and price all come from the meal size on the server.
  mealSizeId: z.string().min(1).max(64),
  // Meal time keys.
  meals: z.array(z.string().min(1).max(32)).max(12),
  // The order period, the weekday set of it and how many: the server derives the day count.
  periodId: z.string().min(1).max(64),
  weekdays: z.array(z.enum(WEEKDAY_CODES)).min(1).max(7),
  count: z.coerce.number().int().min(1).max(312),
  startDate: isoDate,
  // The last day, for a custom period only.
  endDate: isoDate.optional(),
  addressId: z.string().min(1).optional(),
  // Set when the order converts a lead; the lead is marked converted with it.
  inquiryId: z.string().min(1).optional(),
  // Prepaid waits for its money; cash on delivery, or absent, starts now.
  payBy: z.enum(PAY_BY).optional(),
  notes: z.string().trim().max(2000).transform((v) => v || undefined).optional(),
  // Spend as many of the customer's coins as the kitchen allows; absent means no.
  useCoins: z.boolean().optional(),
  // A coupon code; the server judges it and works out what it takes off.
  couponCode: typedCode.optional(),
  // One of the kitchen's delivery slots; the server checks it against settings.
  deliverySlot: z.string().max(32).optional(),
});
export const orderSlotSchema = z.object({ id: z.string().min(1).max(64), slot: z.string().max(32).nullable() });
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
export const moveDaySchema = dayActionSchema.extend({ to: isoDate });
export const orderStartSchema = z.object({ id: z.string().min(1).max(64), start: isoDate });
export const orderNotesSchema = z.object({ id: z.string().min(1).max(64), notes: z.string().trim().max(2000).transform((v) => v || null) });
export const orderAddressSchema = z.object({ id: z.string().min(1).max(64), addressId: z.string().min(1).max(64) });
export const dayAddressSchema = z.object({ orderId: z.string().min(1).max(64), date: isoDate, addressId: z.string().min(1).max(64).nullable() });
export const lookoutSchema = z.object({ id: z.string().min(1).max(64), flag: z.object({ note: z.string().trim().max(500).nullable() }).nullable() });
export const orderOwnerSchema =z.object({ id: z.string().min(1).max(64), userId: z.string().max(64).nullable() });
export const activitySchema = z.object({
  id: z.string().min(1).max(64),
  cursor: z.string().regex(/^\d+:\d+$/).optional(),
  q: z.string().trim().max(80).optional(),
  type: z.string().max(32).optional(),
  by: z.enum(["staff", "customer", "system"]).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
});
/** Entries that say what was paid; only for someone who may see payments. */
export const PAYMENT_ACTIVITY = ["payment", "payment_link", "payment_cancelled", "refund", "stripe_refund", "dispute", "reference_changed", "payment_reminder"];
