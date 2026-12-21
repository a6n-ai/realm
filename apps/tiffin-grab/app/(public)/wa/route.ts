import { siteForPlanType } from "@/lib/brand";
import { planTypeForHost } from "@/lib/routing/apex";
import { resolveWhatsApp, type WhatsAppResolver } from "@/lib/services/whatsapp/config.d1";

// /wa on any of our hosts: the short link for the Business Profile, cards and the site. The site comes from the host
// (tiffingrab.ca or health.), so each one opens its own chat. A site with no WhatsApp number saved (or a failed settings
// read) sends visitors to the Contact page, so a link already printed or on a policy page never dead-ends.
// 302, not 301: browsers keep a 301 for good, and the target is ours to change.
// The resolver is a parameter so a test can swap it without module mocks.
export async function GET(request: Request, resolve: WhatsAppResolver = resolveWhatsApp) {
  const site = siteForPlanType(planTypeForHost(request.headers.get("host") ?? new URL(request.url).host));
  const { href } = await resolve(site).catch(() => ({ href: null }));
  return new Response(null, { status: 302, headers: { Location: href ?? "/contact", "Cache-Control": "public, max-age=300" } });
}
