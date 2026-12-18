"use server";

import { z } from "zod";
import { sanitizeEmailHtml } from "@relay/email/sanitize";
import type { ActionResult } from "@/lib/actions/action-result";
import { ValidationError } from "@foundry/commons";
import { staffAction } from "@/lib/actions/staff-action.d1";
import { PROMO_PLACEMENTS } from "@/db/schema/promotions";
import { promotionsService } from "@/lib/promotions/promotions.service";
import { parseSite } from "@/lib/brand";
import { revalidatePublicSite } from "@/lib/landing/revalidate-site";

const emptyToNull = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v);
const optText = (max: number) => z.preprocess(emptyToNull, z.string().trim().max(max).nullable());

const schema = z.object({
  title: z.string().trim().min(1, "Title is required").max(120),
  blurb: optText(160),
  badge: optText(24),
  body: z.string().max(200_000).nullable(),
  html: z.string().max(200_000).nullable(),
  // Uploads come back as /api/files/... unless FILES_PUBLIC_BASE_URL points at the CDN.
  imageUrl: z.preprocess(emptyToNull, z.string().trim().regex(/^(\/api\/files\/|https?:\/\/)/, "Upload an image or use an http(s) link").max(500).nullable()),
  couponCode: optText(64),
  ctaLabel: z.string().trim().min(1, "Button label is required").max(40),
  ctaHref: z.preprocess(emptyToNull, z.string().trim().regex(/^(\/(?!\/)|https?:\/\/)/, "Link must start with / or https://").max(500).nullable()),
  placements: z.array(z.enum(PROMO_PLACEMENTS)).min(1, "Pick at least one place to show it"),
  startsAt: z.number().int().nullable(),
  endsAt: z.number().int().nullable(),
  active: z.boolean(),
  priority: z.number().int().min(-1000).max(1000),
}).refine((v) => v.startsAt == null || v.endsAt == null || v.endsAt > v.startsAt, { message: "End must be after start", path: ["endsAt"] });

export type PromotionInput = z.input<typeof schema>;

const OPTS = { guard: { settings: ["write"] }, revalidate: [["/dashboard/settings/promotions", "layout"]] } as const;

export async function savePromotionAction(publicId: string | null, input: PromotionInput, siteKey?: string): Promise<ActionResult<{ publicId: string }>> {
  return staffAction(OPTS, async () => {
    const parsed = schema.safeParse(input);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid promotion");
    const v = parsed.data;
    const couponCode = v.couponCode ? await promotionsService.assertLinkableCoupon(v.couponCode, v.endsAt) : null;
    // Stored html is rendered on the public site, so it always goes through the email sanitizer first.
    const html = v.html?.trim() ? sanitizeEmailHtml(v.html).html : null;
    // A promotion keeps the site it was created on; only a create takes one from the form.
    const values = { ...v, couponCode, html, body: v.body?.trim() ? v.body : null, ...(publicId ? {} : { site: parseSite(siteKey) }) };
    const row = publicId ? await promotionsService.update(publicId, values) : await promotionsService.create(values);
    revalidatePublicSite();
    return { publicId: row.publicId, message: "Promotion saved" };
  });
}

export async function setPromotionActiveAction(publicId: string, active: boolean): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    await promotionsService.update(publicId, { active });
    revalidatePublicSite();
    return active ? "Promotion switched on" : "Promotion switched off";
  });
}
