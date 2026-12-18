import { Suspense, type ReactNode } from "react";
import { NavRating } from "@/components/landing/landing-reviews";
import { PublicFooterView, PublicShellView } from "@/components/landing/public-shell-view";
import { publicChromeData, publicFooterData } from "@/lib/wire/landing-pages.d1";
import type { PublicSite } from "@/lib/landing/public-shell.page-data";

export { dashless, PageIntro } from "@/components/landing/public-shell-view";

export async function PublicShell({ children, site = "tiffin" }: { children: ReactNode; site?: PublicSite }) {
  const chrome = await publicChromeData(site);
  return (
    <PublicShellView
      site={site}
      chrome={chrome}
      rating={<Suspense fallback={null}><NavRating site={site === "health" ? "healthgrab" : "tiffingrab"} /></Suspense>}
      footer={<PublicFooter site={site} faq={chrome.faq} />}
    >
      {children}
    </PublicShellView>
  );
}

async function PublicFooter({ site, faq }: { site: PublicSite; faq: boolean }) {
  return <PublicFooterView site={site} faq={faq} {...await publicFooterData(site)} />;
}
