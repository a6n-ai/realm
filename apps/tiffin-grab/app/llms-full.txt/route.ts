import { reviewsConnected } from "@/lib/landing/reviews";
import { llmsFullTxt } from "@/lib/landing/llms-text";
import { loadFaqGroups } from "@/lib/landing/faq-data";
import { loadSiteFacts } from "@/lib/landing/site-facts";
import { publicOrigin } from "@/lib/routing/apex";

// Same live data and edge caching as /llms.txt, plus the FAQ answers and price list in full.
const HEADERS = { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=300, s-maxage=300, stale-while-revalidate=3600" };

export async function GET() {
  const [facts, reviews, faq] = await Promise.all([loadSiteFacts(), reviewsConnected("tiffingrab"), loadFaqGroups(null, "tiffingrab")]);
  return new Response(llmsFullTxt(facts, publicOrigin(), { reviews, faq }), { headers: HEADERS });
}
