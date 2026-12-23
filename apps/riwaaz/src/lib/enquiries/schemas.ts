import { z } from "zod";

export const enquiryInput = z.object({
  name: z.string().trim().min(1).max(120),
  contact: z.string().trim().min(3).max(160),
  occasion: z.string().trim().min(1).max(2000),
  // Honeypot: a real visitor never sees this field, so any value means a bot.
  website: z.string().max(0).optional(),
});

export type EnquiryInput = z.infer<typeof enquiryInput>;
