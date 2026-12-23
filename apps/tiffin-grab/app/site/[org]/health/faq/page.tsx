import type { Metadata } from "@/lib/web/metadata";
import { notFound } from "@/lib/web/navigation";
import { HealthFaqView } from "@/components/landing/health/faq-view";
import { loadFaqGroups } from "@/lib/wire/public-site.d1";
import { FAQ_PAGE } from "@/lib/landing/faq-meta";
import { pageMeta } from "@/lib/landing/meta";
import { siteOrgId } from "@/lib/tenant/site-org.d1";

export const metadata: Metadata = pageMeta(FAQ_PAGE.health.title, FAQ_PAGE.health.description, FAQ_PAGE.health.path);
export const revalidate = 3600;
export const dynamic = "error";

// No saved HealthGrab questions, no page.
export default async function HealthFaqPage({ params }: { params: Promise<{ org: string }> }) {
  const saved = await loadFaqGroups(await siteOrgId((await params).org), "healthgrab");
  if (saved.length === 0) notFound();
  return <HealthFaqView groups={saved} />;
}
