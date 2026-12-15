import { z } from "zod";

const id = z.string().min(1).max(64);
const date = z.iso.date();
const monday = date.refine((d) => new Date(`${d}T00:00:00Z`).getUTCDay() === 1);

// Left out, the week and the day are the current ones in the kitchen's time zone.
export const weekSchema = z.object({ weekStart: monday.optional() }).prefault({});
export const MAX_CALENDAR_WEEKS = 12;
export const calendarSchema = z.object({ from: monday.optional(), weeks: z.number().int().min(1).max(MAX_CALENDAR_WEEKS).default(4) }).prefault({});
export const dayListSchema = z.object({ date: date.optional() }).prefault({});
export const weekStartSchema = z.object({ weekStart: monday });
export const addItemSchema = z.object({ date, dishId: id });
export type AddItemInput = z.infer<typeof addItemSchema>;
export const itemSchema = z.object({ id });
export const replaceItemSchema = z.object({ id, dishId: id });
export const categorySchema = z.object({ category: z.string().min(1).max(32) });
