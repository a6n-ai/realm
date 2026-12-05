import type { Metadata } from "next";
import { MenuPageView } from "@/components/landing/menu-page-view";
import { menuPageData } from "@/lib/landing/menu-page.page-data";
import { pageMetaOf } from "@/lib/landing/meta";
import { BRAND_PAGES } from "@/lib/landing/page-text";
import { siteOrgId } from "@/lib/tenant/site-org";
import "@/components/landing/styles/menu.css";

export const metadata: Metadata = pageMetaOf(BRAND_PAGES.menu);
export const revalidate = 300;
export const dynamic = "error";

export default async function MenuPage({ params }: { params: Promise<{ org: string }> }) {
  return <MenuPageView {...await menuPageData(await siteOrgId((await params).org))} />;
}
