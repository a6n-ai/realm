import { NavigationProgress } from "@foundry/navigation/progress";
import { createRootRoute, HeadContent, Outlet, Scripts, type ErrorComponentProps, useRouterState } from "@tanstack/react-router";
import { ThemeProvider, THEME_STORAGE_KEY, themeInitScript } from "@foundry/themes";
import { InlineScript } from "@foundry/ui/inline-script";
import { NavigationProvider } from "@foundry/ui/navigation";
import { ErrorView } from "@/app/error-view";
import { SITE_NAME, SITE_PITCH, SITE_TAGLINE } from "@/lib/brand";
import { buildMetadata } from "@/lib/seo";
import { metadataToHead } from "@/lib/seo/meta-to-head";
import appCss from "@/app/globals.css?url";
import crmCss from "@/app/crm.css?url";
import fontsCss from "../shims/fonts.css?url";
import { tanstackNavigation } from "../navigation";
import { Toaster } from "@foundry/ui/toast";

const THEME_BOOT = `(function(){try{var k="${THEME_STORAGE_KEY}";if(!localStorage.getItem(k)){}}catch(e){}})();${themeInitScript}`;

const root = metadataToHead(buildMetadata({ title: `${SITE_NAME} · ${SITE_TAGLINE}`, description: SITE_PITCH, path: "/" }));

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      // Text follows the OS text size: every font size is rem on the shared scale (@foundry/themes tokens.css).
      { name: "text-scale", content: "scale" },
      ...root.meta,
    ],
    // No root canonical link: links are not merged by key, so a page's own canonical would sit beside it.
    links: [
      { rel: "stylesheet", href: fontsCss },
      { rel: "stylesheet", href: appCss },
      { rel: "stylesheet", href: crmCss },
      { rel: "icon", href: "/icon.svg", type: "image/svg+xml" },
    ],
  }),
  shellComponent: Document,
  component: Outlet,
  errorComponent: RootError,
  notFoundComponent: NotFound,
});

function Document({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <InlineScript html={THEME_BOOT} />
        <HeadContent />
      </head>
      <body>
        <NavigationProvider adapter={tanstackNavigation}>
          <NavigationProgress useRouterState={useRouterState} />
          <ThemeProvider>
            {children}
            <Toaster />
          </ThemeProvider>
        </NavigationProvider>
        <Scripts />
      </body>
    </html>
  );
}

function RootError({ error, reset }: ErrorComponentProps) {
  return <ErrorView error={error} reset={reset} />;
}

function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 px-6 text-center">
      <h1 className="text-lg font-semibold">Page not found</h1>
      <a href="/" className="text-muted-foreground text-sm underline">
        Back to the home page
      </a>
    </main>
  );
}
