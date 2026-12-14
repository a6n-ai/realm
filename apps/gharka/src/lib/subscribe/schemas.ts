import { z } from "zod";
import { addressSchema } from "../customers/schemas";
import { isoDate } from "../settings/schemas";

const meals = z.array(z.string().min(1).max(64)).min(1).max(20);

export const quoteSchema = z.object({
  mealSizeId: z.string().min(1).max(64),
  days: z.coerce.number().int().min(1).max(312),
  freq: z.string().min(1).max(64).optional(),
  meals,
});
export type QuoteInput = z.infer<typeof quoteSchema>;

export const deliverySchema = z.object({
  // Taken only for a record the customer made; staff-typed names stay.
  name: z.string().trim().min(1).max(80).optional(),
  phone: z.string().trim().min(1).max(32),
  dietary: z.string().trim().max(1000).optional(),
  address: addressSchema,
});
export type DeliveryInput = z.infer<typeof deliverySchema>;

export const ordersDeliveriesSchema = z.object({ orderId: z.string().min(1).max(64) });
export const myDaySchema = z.object({ orderId: z.string().min(1).max(64), date: isoDate });
export const chooseDishSchema = z.object({ orderId: z.string().min(1).max(64), date: isoDate, category: z.string().min(1).max(64), dishId: z.string().min(1).max(64) });
// A day costs about a dozen queries and a request may run 1000, so a call takes at most 31 days each way.
export const DAYS_PER_CALL = 31;
const days = z.array(isoDate).max(DAYS_PER_CALL).transform((list) => [...new Set(list)]);
export const changeDaysSchema = z.object({ orderId: z.string().min(1).max(64), pause: days, resume: days });
export const changeDaySchema = z.object({ orderId: z.string().min(1).max(64), date: isoDate, action: z.enum(["pause", "resume", "move"]), to: isoDate.optional() });

// No customer and no money: the session says who, the server says how much.
export const placeOrderSchema = z.object({
  mealSizeId: z.string().min(1).max(64),
  days: z.coerce.number().int().min(1).max(312),
  start: isoDate,
  freq: z.string().min(1).max(64).optional(),
  meals,
  useCoins: z.boolean().optional(),
});
export type PlaceOrderInput = z.infer<typeof placeOrderSchema>;

export const overlapSchema = z.object({
  days: z.coerce.number().int().min(1).max(312),
  // A date off the calendar would never count as a delivery day, so the date walk would not end.
  start: isoDate,
  freq: z.string().min(1).max(64).optional(),
});
