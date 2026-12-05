import { healthOrigin, planTypeForHost, publicOrigin } from "@/lib/routing/apex";
import { TEMPLATES } from "@/lib/catalog/templates";

// A route, not public/robots.txt: Assets would serve a static file before the Worker on every host,
// and each host names its own sitemap.
const RULES = `# Public marketing pages are crawlable; the signed-in app and its APIs are not.
# Rules match by prefix, so the customer area uses /me$ and /me/ — a bare /me
# would also block /menu.
# Content Signals (contentsignals.org): search engines, AI answers that cite us, and AI training may all
# use the public pages. Being found and quoted is the point of them; flip ai-train to no to opt out of training.
User-agent: *
Content-Signal: search=yes, ai-input=yes, ai-train=yes
Allow: /
Allow: /api/public/
Allow: /api/files/public/merchant/
Disallow: /api/
Disallow: /dashboard
Disallow: /me$
Disallow: /me/
Disallow: /checkout
Disallow: /activate
Disallow: /lock

# AI crawlers, named so the policy is explicit: welcome on the public pages, same app areas closed.
# A crawler follows only the group that names it (not *), so these rules repeat the ones above.
User-agent: GPTBot
User-agent: OAI-SearchBot
User-agent: ChatGPT-User
User-agent: ClaudeBot
User-agent: Claude-SearchBot
User-agent: Claude-User
User-agent: Claude-Web
User-agent: anthropic-ai
User-agent: PerplexityBot
User-agent: Perplexity-User
User-agent: Google-Extended
User-agent: Applebot-Extended
User-agent: CCBot
Content-Signal: search=yes, ai-input=yes, ai-train=yes
Allow: /
Allow: /api/public/
Allow: /api/files/public/merchant/
Disallow: /api/
Disallow: /dashboard
Disallow: /me$
Disallow: /me/
Disallow: /checkout
Disallow: /activate
Disallow: /lock

`;

export function GET(request: Request) {
  const health = TEMPLATES[planTypeForHost(request.headers.get("host"))].hostPrefix !== null;
  const sitemap = `${health ? healthOrigin() : publicOrigin()}/sitemap.xml`;
  return new Response(`${RULES}Sitemap: ${sitemap}\n`, {
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600", vary: "host" },
  });
}
