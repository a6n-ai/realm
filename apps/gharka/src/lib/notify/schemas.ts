import { z } from "zod";

export const EMAIL_STATUSES = ["pending", "sent", "suppressed", "failed"] as const;
export const emailListSchema = z.object({
  q: z.string().max(100).optional(),
  status: z.enum(EMAIL_STATUSES).optional().catch(undefined),
  event: z.string().max(32).optional().catch(undefined),
  page: z.number().int().min(1).max(1000).catch(1),
});
export type EmailListInput = z.infer<typeof emailListSchema>;

export const unsubscribedSchema = z.object({
  q: z.string().max(100).optional(),
  reason: z.string().max(20).optional(),
  page: z.number().int().min(1).max(1000),
});
export const removeBlockSchema = z.object({ email: z.string().email().max(254), reason: z.enum(["unsubscribe", "bounce", "complaint", "manual"]) });
export const addBlockSchema = z.object({ email: z.string().trim().email().max(254) });

export const templateEventSchema = z.object({ event: z.string().max(32) });
export const saveTemplateSchema = z.object({ event: z.string().max(32), subject: z.string().max(200), body: z.string().max(5000), details: z.string().max(2000).optional() });

export const remindersSchema = z.object({
  paymentDays: z.number().int().min(1).max(60).nullable(),
  renewalDays: z.number().int().min(1).max(30).nullable(),
});
export type RemindersInput = z.infer<typeof remindersSchema>;
