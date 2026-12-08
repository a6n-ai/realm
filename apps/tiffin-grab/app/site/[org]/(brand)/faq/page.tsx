import { siteOrgId } from "@/lib/tenant/site-org";
import type { Metadata } from "next";
import { FaqView } from "@/components/landing/faq-view";
import { pageMeta } from "@/lib/landing/meta";
import { loadFaqGroups } from "@/lib/landing/faq-data";
import { FAQ_PAGE } from "@/lib/landing/faq-meta";

export const metadata: Metadata = pageMeta(FAQ_PAGE.tiffin.title, FAQ_PAGE.tiffin.description, FAQ_PAGE.tiffin.path);
export const revalidate = 3600;
export const dynamic = "error";

// An admin-edited list (Settings > Public Website > FAQ, org-scoped) wins; otherwise the default list is built from live data.
export default async function FaqPage({ params }: { params: Promise<{ org: string }> }) {
  return <FaqView groups={await loadFaqGroups(await siteOrgId((await params).org), "tiffingrab")} />;
}
