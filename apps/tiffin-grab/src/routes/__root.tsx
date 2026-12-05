import { createRootRoute, HeadContent, Outlet, Scripts, useRouter } from "@tanstack/react-router";
import { ThemeProvider, themeInitScript } from "@foundry/themes";
import { InlineScript } from "@foundry/ui/inline-script";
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
import { BRAND_NAME } from "@/lib/brand";
import { isAppPath } from "@/lib/routing/apex";
import { brandGroundCss, splashInitScript } from "@/lib/splash/handoff";
import fontsCss from "../shims/fonts.css?url";
import { isForbiddenError } from "../shims/next-navigation";

export const Route = createRootRoute({
  head: ({ matches }) => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      // Text follows the OS text size: every font size is rem on the shared scale (@foundry/themes tokens.css).
      { name: "text-scale", content: "scale" },
      { title: BRAND_NAME },
      { name: "description", content: "Customizable tiffin subscriptions across the GTA." },
    ],
    links: [
      { rel: "stylesheet", href: fontsCss },
      // One Tailwind build per area, never both in a document (components/area-boundary.tsx loads across them in full).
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
      {/* eslint-disable-next-line @next/next/no-head-element -- TanStack renders the document; the Next head rule does not apply */}
      <head>
        <InlineScript html={themeInitScript} />
        {/* Keeps the splash up from this page's first paint when the page before raised it. */}
        <InlineScript html={splashInitScript} />
        <style>{brandGroundCss}</style>
        <HeadContent />
      </head>
      <body className="flex min-h-full flex-col">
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
