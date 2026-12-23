import { z } from "zod";
import { sourceKey } from "../lead-sources/schemas";
import { sizeKeySchema } from "../portion-sizes/schemas";

export const STAGES = ["new", "contacted", "quoted", "follow_up", "converted", "lost"] as const;
export type Stage = (typeof STAGES)[number];
export const LOST_REASONS = ["price", "area", "food", "timing", "no_response", "other"] as const;
export const INQUIRY_TABS = ["open", "due", "converted", "lost", "all"] as const;
export type InquiryTab = (typeof INQUIRY_TABS)[number];
export const NOTE_TYPES = ["note", "call", "whatsapp", "email"] as const;

const opt = (max: number) => z.string().trim().max(max).transform((v) => v || undefined).optional();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const fields = {
  name: opt(120),
  phone: opt(32),
  email: z.string().trim().toLowerCase().email().max(254).optional().or(z.literal("").transform(() => undefined)),
  source: sourceKey.optional(),
  planInterest: opt(32),
  tierInterest: sizeKeySchema.optional(),
  daysInterest: z.coerce.number().int().min(1).max(312).optional(),
  preferredStart: isoDate.optional().or(z.literal("").transform(() => undefined)),
  notes: opt(2000),
};

// A lead needs only a name or a phone, so a quick call can be logged (TiffinGrab's rule).
export const createInquirySchema = z.object(fields).refine((i) => i.name || i.phone, { message: "Add a name or a phone number.", path: ["name"] });
export type CreateInquiryInput = z.infer<typeof createInquirySchema>;

export const updateInquirySchema = z.object({ id: z.string().min(1), ...fields }).refine((i) => i.name || i.phone, { message: "Add a name or a phone number.", path: ["name"] });
export type UpdateInquiryInput = z.infer<typeof updateInquirySchema>;

export const stageSchema = z.object({
  id: z.string().min(1),
  stage: z.enum(STAGES).exclude(["converted"]),
  lostReason: z.enum(LOST_REASONS).optional(),
  followUpOn: isoDate.optional(),
});
export const noteSchema = z.object({ id: z.string().min(1), type: z.enum(NOTE_TYPES), note: z.string().trim().min(1).max(2000) });
export const inquiryListSchema = z.object({
  tab: z.enum(INQUIRY_TABS).default("open"),
  q: z.string().trim().max(100).optional(),
  source: z.string().max(32).optional().catch(undefined),
  page: z.coerce.number().int().min(1).default(1),
});
export type InquiryListInput = z.infer<typeof inquiryListSchema>;
export const inquiryIdSchema = z.object({ id: z.string().min(1) });
