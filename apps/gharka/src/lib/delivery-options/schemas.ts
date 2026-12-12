import { z } from "zod";
import { WEEKDAY_CODES } from "../rules";

const id = z.string().min(1).max(64);

export const saveFrequencySchema = z.object({
  id: id.optional(),
  name: z.string().trim().min(1).max(64),
  // Every frequency names its days: they are the one source of which days it means.
  weekdays: z.array(z.enum(WEEKDAY_CODES)).min(1, "Pick at least one delivery day"),
});
export type SaveFrequencyInput = z.infer<typeof saveFrequencySchema>;

export const saveDurationSchema = z.object({ id: id.optional(), days: z.coerce.number().int().min(1).max(312), label: z.string().trim().max(40).optional() });
export type SaveDurationInput = z.infer<typeof saveDurationSchema>;

export const setOptionActiveSchema = z.object({ kind: z.enum(["frequency", "duration"]), id, active: z.boolean() });
export type SetOptionActiveInput = z.infer<typeof setOptionActiveSchema>;
