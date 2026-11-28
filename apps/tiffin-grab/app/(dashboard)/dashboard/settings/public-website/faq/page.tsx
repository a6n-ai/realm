import { Suspense } from "react";
import { HelpCircleIcon } from "lucide-react";
import { PageHeader } from "@/components/ds";
import { requirePagePermission } from "@/lib/auth/guards";
import { getSession } from "@/lib/auth/session";
import { parseSite, type Brand } from "@/lib/brand";
import { SitePicker } from "../../_components/site-picker";
import { listAllFaqs } from "@/lib/landing/faqs.service";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs";
import { FaqManager, FaqManagerSkeleton } from "./manager";

export default async function PublicFaqSettingsPage({ searchParams }: { searchParams: Promise<{ site?: string }> }) {
  const site = parseSite(await searchParams);
  return (
    <div className="grid gap-6">
      <PageHeader icon={HelpCircleIcon} title="FAQ" subtitle="Questions and answers shown on the public /faq page." />
      <SitePicker site={site} href="/dashboard/settings/public-website/faq" />
      <Suspense fallback={<FaqManagerSkeleton />}>
        <FaqData site={site} />
      </Suspense>
    </div>
  );
}

async function FaqData({ site }: { site: Brand }) {
  await requirePagePermission({ settings: ["read"] });
  const session = await getSession();
  const visible = await resolveSessionVisibleOrgIds(session);
  const faqs = await listAllFaqs(visible, site);
  return <FaqManager faqs={faqs} site={site} />;
}
