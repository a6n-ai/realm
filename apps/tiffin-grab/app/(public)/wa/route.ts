import { BRAND_NAME, SUPPORT_E164 } from "@/lib/brand";

export const WHATSAPP_GREETING = `Hi ${BRAND_NAME}! I'd like to know more about your tiffin plans.`;

// tiffingrab.ca/wa, the short link for the Business Profile, cards and the site: one place to change the number or the greeting.
// 302, not 301: browsers keep a 301 for good, and the target is ours to change.
export function GET() {
  const to = `https://wa.me/${SUPPORT_E164}?text=${encodeURIComponent(WHATSAPP_GREETING)}`;
  return new Response(null, { status: 302, headers: { Location: to, "Cache-Control": "public, max-age=300" } });
}
