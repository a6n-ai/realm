import { z } from "zod";

export const PROMO_PLACEMENTS = ["sticker", "popup", "section", "bar"] as const;
export type PromoPlacement = (typeof PROMO_PLACEMENTS)[number];

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const optText = (max: number) => z.string().trim().max(max).optional().transform((v) => v || null);

export const savePromotionSchema = z
  .object({
    id: z.string().min(1).max(64).optional(),
    title: z.string().trim().min(1, "Title is required").max(120),
    blurb: optText(160),
    badge: optText(24),
    imageUrl: optText(500).refine((v) => v == null || /^(\/(?!\/)|https:\/\/)/.test(v), "Image must be an https:// link or a /path"),
    code: optText(64),
    ctaLabel: z.string().trim().min(1, "Button label is required").max(40),
    ctaHref: optText(500).refine((v) => v == null || /^(\/(?!\/)|https:\/\/)/.test(v), "Link must start with / or https://"),
    placements: z.array(z.enum(PROMO_PLACEMENTS)).min(1, "Pick at least one place to show it"),
    startsOn: isoDate.optional(),
    endsOn: isoDate.optional(),
    active: z.boolean().default(true),
    priority: z.coerce.number().int().min(-1000).max(1000).default(0),
  })
  .refine((d) => !d.startsOn || !d.endsOn || d.endsOn >= d.startsOn, { path: ["endsOn"], message: "The last date is before the first" });
export type SavePromotionInput = z.input<typeof savePromotionSchema>;

export const setPromotionActiveSchema = z.object({ id: z.string().min(1).max(64), active: z.boolean() });
