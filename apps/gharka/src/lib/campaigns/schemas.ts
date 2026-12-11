import { z } from "zod";

const id = z.string().min(1).max(100);

export const campaignListSchema = z.object({ q: z.string().max(200).optional(), status: z.string().max(20).optional(), cursor: z.string().max(500).optional() });
export const campaignIdSchema = z.object({ id });
export const campaignEditorSchema = z.object({ id: id.optional() });
export const createCampaignSchema = z.object({ name: z.string().trim().min(1).max(200) });

export const campaignPatchSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  fromEmail: z.string().trim().max(320).nullable().optional(),
  subject: z.string().max(1000).optional(),
  html: z.string().max(2_000_000).optional(),
  text: z.string().max(2_000_000).optional(),
  listIds: z.array(z.string().max(100)).max(200).optional(),
  audienceKind: z.enum(["lists", "hook"]).optional(),
  audienceQuery: z.string().max(1000).nullable().optional(),
});
export const updateCampaignSchema = z.object({ id, patch: campaignPatchSchema });

export const runCampaignSchema = z.object({
  id,
  run: z.discriminatedUnion("kind", [z.object({ kind: z.literal("schedule"), at: z.number().int() }), z.object({ kind: z.literal("pause") }), z.object({ kind: z.literal("resume") }), z.object({ kind: z.literal("cancel") })]),
});
