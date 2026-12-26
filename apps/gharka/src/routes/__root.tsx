import alloFont from "allo-font/fonts/webfonts/AlloVariableFriendly.woff2?url";
import outfitFont from "@fontsource-variable/outfit/files/outfit-latin-wght-normal.woff2?url";
import { NavigationProgress } from "@foundry/navigation/progress";
import { InlineScript } from "@foundry/ui/inline-script";
import { NavigationProvider } from "@foundry/ui/navigation";
import { Toaster } from "@foundry/ui/toast";
import { createRootRoute, HeadContent, Outlet, Scripts, useRouterState } from "@tanstack/react-router";
import { appThemeBootScript, themeBootScript } from "../lib/theme";
import { tanstackNavigation } from "../navigation";
import favicon from "../assets/icons/favicon.svg";
import appCss from "../styles.css?url";

// Staff pages look like a6n and Relay. The sign-in pages look like the public website, so they take no class at all.
// The class sits on <body> so portalled dialogs and menus get it too.
const SIGN_IN = new Set<string>(["/app/login", "/app/forgot-password", "/app/set-password"]);
const hasAdminLook = (matches: { routeId: string }[]) => matches.some((m) => m.routeId === "/app/staff");
// The signed-in customer pages; the public website and the sign-in pages stay light.
const bodyClass = (matches: { routeId: string }[]) =>
  hasAdminLook(matches) ? "admin-ui" : matches.some((m) => SIGN_IN.has(m.routeId)) ? undefined : matches.some((m) => m.routeId.startsWith("/app/")) ? "customer-app" : undefined;

function Document() {
  // Rendered matches, not the target location: the class must not flip before the page does.
  const look = useRouterState({ select: (s) => bodyClass(s.matches) });
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <InlineScript html={themeBootScript} />
        <InlineScript html={appThemeBootScript} />
        <HeadContent />
      </head>
      <body className={look}>
        <NavigationProvider adapter={tanstackNavigation}>
          <NavigationProgress useRouterState={useRouterState} />
          <Outlet />
        </NavigationProvider>
        <Toaster />
        <Scripts />
      </body>
    </html>
  );
}

export const Route = createRootRoute({
  head: ({ matches }) => ({
    meta: [{ charSet: "utf-8" }, { name: "viewport", content: "width=device-width, initial-scale=1" }, { title: "Gharka" }],
    links: [
      // Fonts need crossOrigin even from our own host, or the browser fetches them twice.
      { rel: "preload", as: "font", type: "font/woff2", crossOrigin: "anonymous", href: hasAdminLook(matches) ? alloFont : outfitFont },
      { rel: "stylesheet", href: appCss },
      { rel: "icon", type: "image/svg+xml", href: favicon },
    ],
  }),
  component: Document,
  notFoundComponent: () => (
    <main className="mx-auto grid max-w-sm gap-2 p-6 text-center">
      <h1 className="text-xl font-semibold">Page not found</h1>
      <p className="text-muted-foreground">It does not exist or has moved.</p>
      {/* A full load: both hosts share the route tree, and <Link to="/"> would show the public home on the app host. */}
      <a href="/" className="mx-auto inline-flex min-h-11 items-center underline underline-offset-4">
        Back to the start
      </a>
    </main>
  ),
});
