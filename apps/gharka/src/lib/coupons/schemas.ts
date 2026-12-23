import { z } from "zod";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
// Staff type it as they like; the stored form is upper case.
export const couponCode = z.string().trim().min(2).max(40).regex(/^[A-Za-z0-9_-]+$/, "Letters, digits, - and _ only").transform((v) => v.toUpperCase());
// Blank is no limit.
const limit = z.coerce.number().int().min(1).max(1_000_000).optional();

export const saveCouponSchema = z
  .object({
    id: z.string().min(1).optional(),
    code: couponCode,
    // Percent as staff type it (12.5); stored x100.
    percent: z.coerce.number().positive().max(100).multipleOf(0.01).optional(),
    amountAed: z.coerce.number().positive().max(100_000).multipleOf(0.01).optional(),
    minOrderAed: z.coerce.number().min(0).max(1_000_000).multipleOf(0.01).default(0),
    startsOn: isoDate.optional(),
    endsOn: isoDate.optional(),
    maxUses: limit,
    perCustomer: limit,
    firstOrderOnly: z.boolean().default(false),
    active: z.boolean().default(true),
  })
  .refine((d) => (d.percent === undefined) !== (d.amountAed === undefined), { path: ["percent"], message: "Give a percent or an amount, not both" })
  .refine((d) => !d.startsOn || !d.endsOn || d.endsOn >= d.startsOn, { path: ["endsOn"], message: "The last date is before the first" });
export type SaveCouponInput = z.infer<typeof saveCouponSchema>;

/** A code a customer typed: any text, so a typo is "not valid" and not a form error. */
export const typedCode = z.string().trim().min(1).max(40).transform((v) => v.toUpperCase());
