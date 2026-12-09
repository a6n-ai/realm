import { z } from "zod";

// What an organisation has until it edits the list; the keys match what was stored before the table.
export const DEFAULT_SOURCES = [
  { key: "website", name: "Website" },
  { key: "instagram", name: "Instagram" },
  { key: "whatsapp", name: "WhatsApp" },
  { key: "referral", name: "Referral" },
  { key: "walk-in", name: "Walk-in" },
  { key: "other", name: "Other" },
] as const;

export type LeadSource = { key: string; name: string; active: boolean };

export const sourceKey = z.string().trim().min(1).max(32);
export const saveSourceSchema = z.object({
  // Absent for a new source: the key is then made from the name.
  key: sourceKey.optional(),
  name: z.string().trim().min(1).max(60),
  active: z.boolean().default(true),
});
export type SaveSourceInput = z.infer<typeof saveSourceSchema>;

export const sourceName = (sources: readonly LeadSource[], key: string | null) => (key ? (sources.find((s) => s.key === key)?.name ?? key) : "—");

/** What a picker offers: the active sources, plus the one the record already has. */
export const pickable = (sources: readonly LeadSource[], current?: string | null) =>
  sources.filter((s) => s.active || s.key === current).map((s) => ({ value: s.key, label: s.name }));
