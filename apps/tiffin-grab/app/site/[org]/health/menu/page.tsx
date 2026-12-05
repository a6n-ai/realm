import type { Metadata } from "next";
import { HealthMenuView } from "@/components/landing/health/menu-view";
import { healthMenuPageData } from "@/lib/landing/health-menu.page-data";
import { pageMetaOf } from "@/lib/landing/meta";
import { HEALTH_PAGE_TEXT } from "@/lib/landing/page-text";
import { siteOrgId } from "@/lib/tenant/site-org";
import "@/components/landing/styles/menu.css";
import "@/components/landing/styles/home.css";

export const metadata: Metadata = pageMetaOf(HEALTH_PAGE_TEXT.menu);
export const revalidate = 300;
export const dynamic = "error";

// The site shows its main category only (healthy); there is no category switch.
export default async function HealthMenuPage({ params }: { params: Promise<{ org: string }> }) {
  return <HealthMenuView {...await healthMenuPageData(await siteOrgId((await params).org))} />;
}
