import { z } from "zod";

export const DISCOUNT_KINDS = ["delivery", "duration", "meal_size"] as const;
export type DiscountKind = (typeof DISCOUNT_KINDS)[number];

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
// Percent as staff type it (12.5); stored x100.
const percent = z.coerce.number().positive().max(50).multipleOf(0.01);

export const saveDiscountSchema = z
  .object({
    id: z.string().min(1).optional(),
    kind: z.enum(DISCOUNT_KINDS).default("duration"),
    // The frequency or meal size it is for; none means every one.
    targetId: z.string().min(1).max(64).optional(),
    label: z.string().trim().min(1).max(80),
    minDays: z.coerce.number().int().min(2).max(312).optional(),
    percent: percent.optional(),
    // AED off each delivery day; meal sizes only.
    amountAed: z.coerce.number().positive().max(1000).multipleOf(0.01).optional(),
    startsOn: isoDate.optional(),
    endsOn: isoDate.optional(),
    active: z.boolean().default(true),
  })
  .refine((d) => d.kind !== "duration" || d.minDays !== undefined, { path: ["minDays"], message: "Say from how many delivery days" })
  .refine((d) => (d.kind === "meal_size" ? (d.percent === undefined) !== (d.amountAed === undefined) : d.percent !== undefined && d.amountAed === undefined), {
    path: ["percent"],
    message: "Give a percent, or for a meal size an amount",
  })
  .refine((d) => !d.startsOn || !d.endsOn || d.endsOn >= d.startsOn, { path: ["endsOn"], message: "The last date is before the first" });
export type SaveDiscountInput = z.infer<typeof saveDiscountSchema>;

export const saveCapSchema = z.object({ maxPercent: z.coerce.number().min(1).max(100).multipleOf(0.01).nullable() });
export type SaveCapInput = z.infer<typeof saveCapSchema>;
