import { createFileRoute, Outlet } from "@tanstack/react-router";
import { Bricolage_Grotesque, DM_Sans } from "next/font/google";
import { TimezoneProvider } from "@foundry/design-system/timezone-provider";
import marketingCss from "@/app/marketing.css?url";
import { InteriorPage } from "@/components/marketing/interior-page";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { loadMarketingShell } from "../lib/marketing.fns";

const display = Bricolage_Grotesque({ subsets: ["latin"], weight: "variable", axes: ["opsz"], variable: "--font-xl-display" });
const body = DM_Sans({ subsets: ["latin"], weight: "variable", axes: ["opsz"], variable: "--font-xl-body" });

export const Route = createFileRoute("/_marketing")({
  loader: () => loadMarketingShell(),
  // Moving between public pages keeps the header and footer it has.
  staleTime: 5 * 60_000,
  head: () => ({ links: [{ rel: "stylesheet", href: marketingCss }] }),
  component: () => (
    <Shell>
      <Outlet />
    </Shell>
  ),
  notFoundComponent: () => (
    <Shell>
      <InteriorPage kicker="404" title="We could not find that page." body="It may have moved. The home page has everything we run." cta="Back to home" href="/" />
    </Shell>
  ),
});

function Shell({ children }: { children: React.ReactNode }) {
  const { timezone, footerClasses } = Route.useLoaderData();
  return (
    <TimezoneProvider tz={timezone}>
      <div className={`xl ${display.variable} ${body.variable}`}>
        <a href="#main" className="xl-skip">
          Skip to content
        </a>
        <SiteHeader />
        <main id="main">{children}</main>
        <SiteFooter classes={footerClasses} />
      </div>
    </TimezoneProvider>
  );
}
