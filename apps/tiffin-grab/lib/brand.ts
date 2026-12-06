// Relative: vitest.config.ts loads this file through lib/runtime/env, before the @/ alias exists.
import { TEMPLATES } from "./catalog/templates";
import type { PlanType } from "@/db/schema/enums";

export const BRAND_NAME = "TiffinGrab";
export const SITE_DESCRIPTION = "Customizable tiffin subscriptions across the GTA.";
export const HEALTH_BRAND_NAME = "HealthGrab";
export const BRAND_HOST = "tiffingrab.ca";
export const SITE_URL = `https://${BRAND_HOST}`;

// Plain module, so server pages and the client chat button read the same strings: a constant exported from
// a "use client" file is a client reference on the server, not the value.
// Public support line (WhatsApp and phone).
export const SUPPORT_E164 = "16472449813";
const e = SUPPORT_E164;
export const CONTACT_PHONE = `+${e[0]} (${e.slice(1, 4)}) ${e.slice(4, 7)}-${e.slice(7)}`;
export const CONTACT_EMAIL = "info@tiffingrab.ca";
/** The business address as registered in Merchant Center. Google compares the website with it, so they must match. */
export const BUSINESS_ADDRESS = { street: "130 Westmore Drive", area: "Etobicoke", city: "Toronto", region: "ON", postalCode: "M9V 5E2", country: "CA" } as const;
export const BUSINESS_ADDRESS_LINE = `${BUSINESS_ADDRESS.street}, ${BUSINESS_ADDRESS.area}, ${BUSINESS_ADDRESS.city}, ${BUSINESS_ADDRESS.region} ${BUSINESS_ADDRESS.postalCode}, Canada`;

/** The public sites: one key names both the mail sender and the site's own settings. */
export const SITES = ["tiffingrab", "healthgrab"] as const;
export type Brand = (typeof SITES)[number];

/** `?site=` from a searchParams object or URLSearchParams; anything unknown is the main site. */
export function parseSite(input: { site?: string | string[] | undefined } | URLSearchParams | string | null | undefined): Brand {
  const raw = typeof input === "string" ? input : input instanceof URLSearchParams ? input.get("site") : input?.site;
  const v = Array.isArray(raw) ? raw[0] : raw;
  return (SITES as readonly string[]).includes(v ?? "") ? (v as Brand) : "tiffingrab";
}

/** A plan's template ("healthy" or "tiffin") picks the site; a staff-made category follows its template. */
export function siteForPlanType(planType: string | null | undefined): Brand {
  return TEMPLATES[planType as PlanType]?.site ?? "tiffingrab";
}

/** Per-brand name and host for mail and receipts; BRAND_NAME/BRAND_HOST above are the TiffinGrab default. */
export const BRANDS: Record<Brand, { name: string; host: string; accent: string }> = {
  tiffingrab: { name: BRAND_NAME, host: BRAND_HOST, accent: "#F06B1A" },
  healthgrab: { name: HEALTH_BRAND_NAME, host: `health.${BRAND_HOST}`, accent: "#2F8F4E" },
};
