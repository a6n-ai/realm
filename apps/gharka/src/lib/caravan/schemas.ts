import { z } from "zod";

export const connectCaravanSchema = z.object({ apiKey: z.string().trim().min(1).max(500) });
export const sendDaySchema = z.object({ date: z.iso.date() });
