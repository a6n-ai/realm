import type { Db } from "@/db/d1/client";
import type { Brand } from "@/lib/brand";
import { buildFaq, type FaqGroup } from "@/lib/landing/faq-list";
import { loadSiteFactsD1 } from "@/lib/landing/site-facts.d1";
import { listPublicFaqsD1 } from "@/lib/landing/faqs.service.d1";
import { referHeadline } from "@/lib/referrals/headline";
import { loadReferralOfferD1 } from "@/lib/referrals/offer.d1";

/** HealthGrab links and lists /faq only once staff have written a question. */
export async function healthFaqsExistD1(db: Db): Promise<boolean> {
  return (await listPublicFaqsD1(db, null, "healthgrab")).length > 0;
}

/** The FAQ as /faq shows it: an admin-saved list wins, else (main site only) the list built from live data. */
export async function loadFaqGroupsD1(db: Db, orgId: string | null, site: Brand): Promise<FaqGroup[]> {
  const saved = await listPublicFaqsD1(db, orgId, site);
  if (saved.length > 0) return [{ heading: "", items: saved.map((f) => ({ q: f.question, a: f.answer })) }];
  // The generated list is Indian-menu copy: HealthGrab shows no FAQ until staff write one.
  if (site !== "tiffingrab") return [];
  const [facts, offer] = await Promise.all([loadSiteFactsD1(db), loadReferralOfferD1(db)]);
  return buildFaq(facts, offer.on ? referHeadline(offer) : null);
}
