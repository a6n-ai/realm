import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FaqView } from "@/components/landing/faq-view";
import { HEALTH_BRAND_NAME } from "@/lib/brand";
import { pageMeta } from "@/lib/landing/meta";
import { loadFaqGroups } from "@/lib/landing/faq-data";
import { siteOrgId } from "@/lib/tenant/site-org";

export const metadata: Metadata = pageMeta(`FAQ: Delivery, Changes, Pricing | ${HEALTH_BRAND_NAME}`, "How HealthGrab works: delivery, changing what comes on a given day, pricing and payment.", "/faq");
export const revalidate = 3600;
export const dynamic = "error";

// HealthGrab has its own FAQ list; with no questions yet the page does not exist.
export default async function HealthFaqPage({ params }: { params: Promise<{ org: string }> }) {
  const groups = await loadFaqGroups(await siteOrgId((await params).org), "healthgrab");
  if (groups.length === 0) notFound();
  return <FaqView groups={groups} />;
}
