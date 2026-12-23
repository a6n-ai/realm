import { z } from "zod";
import { sourceKey } from "../lead-sources/schemas";

export const STAGES = ["new", "contacted", "quoted", "won", "lost"] as const;
export type Stage = (typeof STAGES)[number];
export const LOST_REASONS = ["price", "timing", "no_response", "went_elsewhere", "other"] as const;
export const ENQUIRY_TABS = ["open", "due", "won", "lost", "all"] as const;
export type EnquiryTab = (typeof ENQUIRY_TABS)[number];
export const NOTE_TYPES = ["note", "call", "whatsapp", "email"] as const;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

// The public form. `website` is a honeypot: people never see it, so any value means a bot.
export const enquiryInput = z.object({
  name: z.string().trim().min(1).max(120),
  contact: z.string().trim().min(3).max(160),
  occasion: z.string().trim().min(1).max(2000),
  website: z.string().max(0).optional(),
});

const fields = {
  name: z.string().trim().min(1).max(120),
  contact: z.string().trim().min(3).max(160),
  occasion: z.string().trim().min(1).max(2000),
  source: sourceKey.optional(),
  notes: z.string().trim().max(2000).transform((v) => v || undefined).optional(),
};
export const createEnquirySchema = z.object(fields);
export type CreateEnquiryInput = z.infer<typeof createEnquirySchema>;
export const updateEnquirySchema = z.object({ id: z.string().min(1), ...fields });
export type UpdateEnquiryInput = z.infer<typeof updateEnquirySchema>;

export const stageSchema = z.object({
  id: z.string().min(1),
  stage: z.enum(STAGES),
  lostReason: z.enum(LOST_REASONS).optional(),
  followUpOn: isoDate.optional(),
});
export const noteSchema = z.object({ id: z.string().min(1), type: z.enum(NOTE_TYPES), note: z.string().trim().min(1).max(2000) });
export const assignSchema = z.object({ id: z.string().min(1), ownerId: z.string().min(1).nullable() });
export const enquiryListSchema = z.object({
  tab: z.enum(ENQUIRY_TABS).default("open"),
  q: z.string().trim().max(100).optional(),
  source: z.string().max(32).optional().catch(undefined),
  page: z.coerce.number().int().min(1).default(1),
});
export type EnquiryListInput = z.infer<typeof enquiryListSchema>;
export const enquiryIdSchema = z.object({ id: z.string().min(1) });
