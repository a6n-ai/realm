import { BRAND_NAME } from "@/lib/brand";
import { siteOrgId } from "@/lib/tenant/site-org";
import type { Metadata } from "next";
import { FaqView } from "@/components/landing/faq-view";
import { pageMeta } from "@/lib/landing/meta";
import { loadFaqGroups } from "@/lib/landing/faq-data";

export const metadata: Metadata = pageMeta(`Tiffin Service FAQ: Delivery, Changes, Pricing | ${BRAND_NAME}`, "How Tiffin Grab works: where we deliver in the GTA, changing what comes on a given day, how pricing works, and how to pay for your plan.", "/faq");
export const revalidate = 3600;
export const dynamic = "error";

// An admin-edited list (Settings > Public Website > FAQ, org-scoped) wins; otherwise the default list is built from live data.
export default async function FaqPage({ params }: { params: Promise<{ org: string }> }) {
  return <FaqView groups={await loadFaqGroups(await siteOrgId((await params).org), "tiffingrab")} />;
}
