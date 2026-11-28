import { referHeadline } from "@/lib/referrals/headline";
import { buildFaq, type FaqGroup } from "@/lib/landing/faq-list";
import { loadSiteFacts } from "@/lib/landing/site-facts";
import { loadReferralOffer } from "@/lib/referrals/offer";
import type { Brand } from "@/lib/brand";
import { listPublicFaqs } from "@/lib/landing/faqs.service";

/** HealthGrab links and lists /faq only once staff have written a question. */
export async function healthFaqsExist(): Promise<boolean> {
  return (await listPublicFaqs(null, "healthgrab")).length > 0;
}

/** The FAQ as /faq shows it: an admin-saved list wins, else (main site only) the list built from live data. */
export async function loadFaqGroups(orgId: string | null, site: Brand): Promise<FaqGroup[]> {
  const saved = await listPublicFaqs(orgId, site);
  if (saved.length > 0) return [{ heading: "", items: saved.map((f) => ({ q: f.question, a: f.answer })) }];
  // The generated list is Indian-menu copy: HealthGrab shows no FAQ until staff write one.
  if (site !== "tiffingrab") return [];
  const [facts, offer] = await Promise.all([loadSiteFacts(), loadReferralOffer()]);
  return buildFaq(facts, offer.on ? referHeadline(offer) : null);
}
