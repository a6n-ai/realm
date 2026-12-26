import { z } from "zod";
import { typedCode } from "../coupons/schemas";
import { addressSchema } from "../customers/schemas";
import { SET_PATTERN } from "../order-periods/period";
import { isoDate } from "../settings/schemas";

const meals = z.array(z.string().min(1).max(64)).min(1).max(20);
// A period pick. The server derives the day count, so no request carries one.
const period = {
  period: z.string().min(1).max(64),
  set: z.string().regex(SET_PATTERN),
  count: z.coerce.number().int().min(1).max(312),
  // The last day of a custom period.
  end: isoDate.optional(),
};

export const quoteSchema = z.object({
  mealSizeId: z.string().min(1).max(64),
  ...period,
  start: isoDate.optional(),
  meals,
});
export type QuoteInput = z.infer<typeof quoteSchema>;

// The pick as the public quote takes it, plus the code the customer typed.
export const couponQuoteSchema = quoteSchema.extend({ code: typedCode });
export type CouponQuoteInput = z.infer<typeof couponQuoteSchema>;

export const periodPricesSchema = z.object({
  plan: z.string().min(1).max(64),
  portion: z.string().min(1).max(64),
  meals: z.string().min(1).max(200),
  set: period.set,
});
export type PeriodPricesInput = z.infer<typeof periodPricesSchema>;

export const deliverySchema = z.object({
  // Taken only for a record the customer made; staff-typed names stay.
  name: z.string().trim().min(1).max(80).optional(),
  phone: z.string().trim().min(1).max(32),
  dietary: z.string().trim().max(1000).optional(),
  address: addressSchema,
});
export type DeliveryInput = z.infer<typeof deliverySchema>;

export const ordersDeliveriesSchema = z.object({ orderId: z.string().min(1).max(64) });
export const paidOrderSchema = z.object({ orderId: z.string().min(1).max(64) });
export const payOrderSchema = paidOrderSchema.extend({ tokenId: z.string().regex(/^ctoken_\w{1,200}$/) });
export const myDaySchema = z.object({ orderId: z.string().min(1).max(64), date: isoDate });
export const chooseDishSchema = z.object({ orderId: z.string().min(1).max(64), date: isoDate, category: z.string().min(1).max(140), dishId: z.string().min(1).max(64) });
// A day costs about a dozen queries and a request may run 1000, so a call takes at most 31 days each way.
export const DAYS_PER_CALL = 31;
const days = z.array(isoDate).max(DAYS_PER_CALL).transform((list) => [...new Set(list)]);
export const changeDaysSchema = z.object({ orderId: z.string().min(1).max(64), pause: days, resume: days });
export const changeDaySchema = z.object({ orderId: z.string().min(1).max(64), date: isoDate, action: z.enum(["pause", "resume", "move"]), to: isoDate.optional() });

// No customer and no money: the session says who, the server says how much.
export const placeOrderSchema = z.object({
  mealSizeId: z.string().min(1).max(64),
  ...period,
  start: isoDate,
  meals,
  useCoins: z.boolean().optional(),
  couponCode: typedCode.optional(),
  deliverySlot: z.string().max(32).optional(),
  // Cash when left out.
  payBy: z.enum(["cash", "card"]).optional(),
});
export type PlaceOrderInput = z.infer<typeof placeOrderSchema>;

export const overlapSchema = z.object({
  ...period,
  // A date off the calendar would never count as a delivery day, so the date walk would not end.
  start: isoDate,
});
