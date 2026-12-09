import { createRootRoute, HeadContent, Outlet, Scripts, useRouter } from "@tanstack/react-router";
import { ThemeProvider, themeInitScript } from "@foundry/themes";
import { InlineScript } from "@foundry/ui/inline-script";
import { NavigationProvider } from "@foundry/ui/navigation";
import { Toaster } from "@foundry/ui/toast";
import { AreaBoundary } from "@/components/area-boundary";
import { BrowserChrome } from "@/components/browser-chrome";
import { CookieConsent } from "@/components/consent/cookie-consent";
import { CrossHostSplash } from "@/components/cross-host-splash";
import { NavPending } from "@/components/landing/nav-pending";
import { NotFoundContent } from "@/components/landing/not-found-content";
import { RootErrorView } from "@/components/landing/root-error-view";
import { MetaPageViews } from "@/components/meta/meta-page-views";
import { AreaTransition } from "@/components/motion/page-transition";
import { StaleDeployReloader } from "@/components/stale-deploy-reloader";
import favicon from "@/app/favicon.ico?url";
import iconSvg from "@/app/icon.svg?url";
import appCss from "@/app/styles/app.css?url";
import publicCss from "@/app/styles/public.css?url";
import { geistMono, geistPixelCircle, geistSans } from "@/app/fonts";
import { BRAND_NAME, SITE_DESCRIPTION } from "@/lib/brand";
import { isAppPath } from "@/lib/routing/apex";
import { brandGroundCss, splashInitScript } from "@/lib/splash/handoff";
import fontsCss from "../shims/fonts.css?url";
import { tanstackNavigation } from "../navigation";
import { isForbiddenError } from "@/lib/web/navigation";

export const Route = createRootRoute({
  head: ({ matches }) => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { name: "text-scale", content: "scale" },
      { title: BRAND_NAME },
      { name: "description", content: SITE_DESCRIPTION },
    ],
    links: [
      { rel: "stylesheet", href: fontsCss },
      // Never both Tailwind builds in one document (components/area-boundary.tsx).
      { rel: "stylesheet", href: isAppPath(matches.at(-1)?.pathname ?? "/") ? appCss : publicCss },
      { rel: "icon", href: favicon, sizes: "any" },
      { rel: "icon", href: iconSvg, type: "image/svg+xml" },
    ],
  }),
  shellComponent: Document,
  component: Outlet,
  errorComponent: RootError,
  notFoundComponent: () => (
    <div className="tg-light-root">
      <main className="tg-land customer-app">
        <NotFoundContent />
      </main>
    </div>
  ),
});

function Document({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`tg-font-poppins ${geistSans.variable} ${geistMono.variable} ${geistPixelCircle.variable} h-full antialiased`}>
      {/* eslint-disable-next-line @next/next/no-head-element -- TanStack renders the document */}
      <head>
        <InlineScript html={themeInitScript} />
        <InlineScript html={splashInitScript} />
        <style>{brandGroundCss}</style>
        <HeadContent />
      </head>
      <body className="flex min-h-full flex-col">
        <NavigationProvider adapter={tanstackNavigation}>
          <ThemeProvider>
            <AreaTransition>{children}</AreaTransition>
            <Toaster />
            <StaleDeployReloader />
            <NavPending />
            <BrowserChrome />
            <CrossHostSplash />
            <CookieConsent />
            <AreaBoundary />
          </ThemeProvider>
        </NavigationProvider>
        <MetaPageViews />
        <Scripts />
      </body>
    </html>
  );
}

function RootError({ error, reset }: { error: unknown; reset: () => void }) {
  const router = useRouter();
  if (isForbiddenError(error)) {
    return (
      <main className="mx-auto grid max-w-sm gap-2 p-6 text-center">
        <h1 className="text-xl font-semibold">No access</h1>
        <p>Your account cannot open this page.</p>
      </main>
    );
  }
  // Never the error's own text: it can carry a query or a row.
  return <RootErrorView reset={() => { reset(); void router.invalidate(); }} />;
}
