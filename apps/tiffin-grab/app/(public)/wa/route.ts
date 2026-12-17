import { whatsappHref } from "@foundry/whatsapp";
import { siteForPlanType } from "@/lib/brand";
import { planTypeForHost } from "@/lib/routing/apex";
import { resolveWhatsApp, whatsappDefaults } from "@/lib/services/whatsapp/config";

// /wa on any of our hosts: the short link for the Business Profile, cards and the site. The site comes from the host
// (tiffingrab.ca or health.), so each one opens its own chat. Works whether or not the button plugin is installed,
// because policy pages link here; a failed settings read falls back to the site's defaults.
// 302, not 301: browsers keep a 301 for good, and the target is ours to change.
export async function GET(request: Request) {
  const site = siteForPlanType(planTypeForHost(request.headers.get("host") ?? new URL(request.url).host));
  const { e164, greeting } = whatsappDefaults(site);
  const { href } = await resolveWhatsApp(site).catch(() => ({ href: whatsappHref(e164, greeting) }));
  return new Response(null, { status: 302, headers: { Location: href, "Cache-Control": "public, max-age=300" } });
}
