import { z } from "zod";

const id = z.string().min(1).max(64);
const date = z.iso.date();
const monday = date.refine((d) => new Date(`${d}T00:00:00Z`).getUTCDay() === 1);

// Left out, the week and the day are the current ones in the kitchen's time zone.
export const weekSchema = z.object({ weekStart: monday.optional() }).prefault({});
// One week at a time; an old `weeks` is dropped by the parse.
export const calendarSchema = z.object({ from: monday.optional() }).prefault({});
export const dayListSchema = z.object({ date: date.optional() }).prefault({});
export const weekStartSchema = z.object({ weekStart: monday });
export const planKeySchema = z.object({ planKey: z.string().min(1).max(140) });
export const addItemSchema = z.object({ date, dishId: id, slot: z.string().max(140).optional() });
export type AddItemInput = z.infer<typeof addItemSchema>;
export const itemSchema = z.object({ id });
export const replaceItemSchema = z.object({ id, dishId: id });
export const categorySchema = z.object({ category: z.string().min(1).max(140) });
