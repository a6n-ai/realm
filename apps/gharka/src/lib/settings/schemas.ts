import { z } from "zod";
import { MOVE_WINDOW_RANGE } from "../orders/move-window";
import { parseSupportHours } from "../tickets/hours";

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s, "Pick a real date");
const isZone = (z0: string) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: z0 });
    return true;
  } catch {
    return false;
  }
};

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

export const saveGeneralSchema = z.object({
  timeZone: z.string().trim().min(1).max(64).refine(isZone, "Unknown timezone"),
  deliveryDays: z.array(z.coerce.number().int().min(0).max(6)).min(1, "Pick at least one delivery day").transform((d) => [...new Set(d)].sort()),
  cutoffHour: z.coerce.number().int().min(0).max(23),
});
export type SaveGeneralInput = z.infer<typeof saveGeneralSchema>;

// Percent x100. UAE VAT is 500; the ceiling catches a percent typed as basis points.
// "HH:MM-HH:MM", start before end: what the packing sheet sorts by.
export const SLOT_PATTERN = /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/;
export const deliverySlotsSchema = z.object({
  slots: z
    .array(z.string().trim().regex(SLOT_PATTERN, "Use HH:MM-HH:MM, like 06:00-09:00"))
    .max(12)
    .refine((list) => list.every((s) => s.slice(0, 5) < s.slice(6)), "Each slot must end after it starts")
    .transform((list) => [...new Set(list)].sort()),
});
export const vatSchema = z.object({ vatBps: z.number().int().min(0, "Use 0 or more").max(3000, "Use 30% or less") });

const pauseLimit = z.number().int().min(1, "Use 1 or more, or leave it empty").max(999).nullable();
export const pauseLimitsSchema = z.object({ maxPauses: pauseLimit, maxPauseDays: pauseLimit, maxPauseStretch: pauseLimit });

export const moveWindowSchema = z.object({
  moveWindowDays: z.number().int().min(MOVE_WINDOW_RANGE.min, `Use ${MOVE_WINDOW_RANGE.min} or more`).max(MOVE_WINDOW_RANGE.max, `Use ${MOVE_WINDOW_RANGE.max} or less`),
});

export const cutoffChangeSchema = z.object({
  fromDate: isoDate,
  untilDate: isoDate.nullable().optional(),
  hour: z.coerce.number().int().min(0).max(23),
  // Stored with the request now; the announcement mail waits for the notification emails.
  notify: z.boolean().default(true),
});
export type CutoffChangeInput = z.infer<typeof cutoffChangeSchema>;

export const idSchema = z.object({ id: z.string().min(1) });

export const holidaySchema = z.object({ date: isoDate, name: z.string().trim().min(1).max(80) });
export type HolidayInput = z.infer<typeof holidaySchema>;

const dayHoursSchema = z.object({ open: z.string(), close: z.string() });
export const supportHoursSchema = z
  .object({
    days: z.array(dayHoursSchema.nullable()).length(7),
    replyWithinHours: z.number().int().min(1).max(168).nullable(),
  })
  .superRefine((val, ctx) => {
    try {
      parseSupportHours(val);
    } catch (err) {
      ctx.addIssue({ code: "custom", message: err instanceof Error ? err.message : "Invalid support hours" });
    }
  });
export type SupportHoursInput = z.infer<typeof supportHoursSchema>;
