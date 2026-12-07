import { InlineScript } from "@foundry/ui/inline-script";
import { Toaster } from "@foundry/ui/toast";
import { createRootRoute, HeadContent, Outlet, Scripts, useRouterState } from "@tanstack/react-router";
import { themeBootScript } from "../lib/theme";
import appCss from "../styles.css?url";

// On <body> so portalled dialogs and menus take the app tokens too. Public pages never get the class.
function Document() {
  const inApp = useRouterState({ select: (s) => /^\/app(\/|$)/.test(s.location.pathname) });
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <InlineScript html={themeBootScript} />
        <HeadContent />
      </head>
      <body className={inApp ? "admin-ui" : undefined}>
        <Outlet />
        <Toaster />
        <Scripts />
      </body>
    </html>
  );
}

export const Route = createRootRoute({
  head: () => ({
    meta: [{ charSet: "utf-8" }, { name: "viewport", content: "width=device-width, initial-scale=1" }, { title: "Gharka" }],
    links: [{ rel: "stylesheet", href: appCss }],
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
