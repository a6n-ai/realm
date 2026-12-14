import { z } from "zod";
import { deliveryDayCount, MAX_PLAN_DAYS } from "../order-periods/period";
import { WEEKDAY_CODES } from "../rules";

const id = z.string().min(1).max(64);

export const savePeriodSchema = z.object({
  id: id.optional(),
  label: z.string().trim().min(1).max(40),
  // Weeks or days of the period; for custom dates, the fewest delivery days.
  days: z.coerce.number().int().min(1).max(MAX_PLAN_DAYS),
  unit: z.enum(["days", "weeks", "custom"]),
  daySets: z.array(z.array(z.enum(WEEKDAY_CODES)).min(1, "Pick at least one delivery day")).min(1, "Add at least one set of days"),
  maxCount: z.coerce.number().int().min(1).max(12),
}).superRefine((p, ctx) => {
  if (p.unit === "custom") return;
  if (p.days > 52) ctx.addIssue({ code: "custom", path: ["days"], message: "The longest length is 52." });
  const longest = Math.max(0, ...p.daySets.map((s) => deliveryDayCount(p, [...new Set(s)], p.maxCount)));
  if (longest > MAX_PLAN_DAYS) ctx.addIssue({ code: "custom", path: ["maxCount"], message: `A customer could take ${longest} delivery days. The most one plan can have is ${MAX_PLAN_DAYS}.` });
});
export type SavePeriodInput = z.infer<typeof savePeriodSchema>;

export const setPeriodActiveSchema = z.object({ id, active: z.boolean() });
export type SetPeriodActiveInput = z.infer<typeof setPeriodActiveSchema>;

export const movePeriodSchema = z.object({ id, direction: z.enum(["up", "down"]) });
export type MovePeriodInput = z.infer<typeof movePeriodSchema>;
