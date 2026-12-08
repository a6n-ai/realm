import geistFont from "@fontsource-variable/geist/files/geist-latin-wght-normal.woff2?url";
import outfitFont from "@fontsource-variable/outfit/files/outfit-latin-wght-normal.woff2?url";
import { InlineScript } from "@foundry/ui/inline-script";
import { Toaster } from "@foundry/ui/toast";
import { createRootRoute, HeadContent, Outlet, Scripts, useRouterState } from "@tanstack/react-router";
import { themeBootScript } from "../lib/theme";
import appCss from "../styles.css?url";

// Staff pages only (customer, auth and public never). On <body> so portalled dialogs and menus get it too.
function Document() {
  // Rendered matches, not the target location: the class must not flip before the page does.
  const admin = useRouterState({ select: (s) => s.matches.some((m) => m.routeId === "/app/staff") });
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <InlineScript html={themeBootScript} />
        <HeadContent />
      </head>
      <body className={admin ? "admin-ui" : undefined}>
        <Outlet />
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
      { rel: "preload", as: "font", type: "font/woff2", crossOrigin: "anonymous", href: matches.some((m) => (m.routeId as string) === "/app/staff") ? geistFont : outfitFont },
      { rel: "stylesheet", href: appCss },
    ],
  }),
  component: Document,
  notFoundComponent: () => (
    <main className="mx-auto grid max-w-sm gap-2 p-6 text-center">
      <h1 className="text-xl font-semibold">Page not found</h1>
      <p className="text-muted-foreground">It does not exist or has moved.</p>
      {/* A full load: both hosts share the route tree, and <Link to="/"> would show the public home on the app host. */}
      <a href="/" className="underline underline-offset-4">
        Back to the start
      </a>
    </main>
  ),
});
