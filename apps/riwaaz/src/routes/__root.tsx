import geistFont from "@fontsource-variable/geist/files/geist-latin-wght-normal.woff2?url";
import { InlineScript } from "@foundry/ui/inline-script";
import { createRootRoute, HeadContent, Outlet, Scripts, useRouterState } from "@tanstack/react-router";
import { themeBootScript } from "../lib/theme";
import appCss from "../styles.css?url";
import staffCss from "../staff.css?url";

// Runs before first paint so a saved dark theme never flashes light.
const themeBoot = `try{document.documentElement.dataset.theme=localStorage.getItem("rr-theme")==="dark"?"dark":"light"}catch(e){}`;

// Sign-in and staff pages share the admin look and its stylesheet; the storefront never loads either.
// The class sits on <body> so portalled dialogs and menus get it too.
const isStaffRoute = (matches: { routeId: string }[]) => matches.some((m) => m.routeId.startsWith("/app"));

function Document() {
  // Rendered matches, not the target location: the class must not flip before the page does.
  const staff = useRouterState({ select: (s) => isStaffRoute(s.matches) });
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {staff ? <InlineScript html={themeBootScript} /> : <script dangerouslySetInnerHTML={{ __html: themeBoot }} />}
        <HeadContent />
      </head>
      <body className={staff ? "admin-ui" : undefined}>
        <Outlet />
        <Scripts />
      </body>
    </html>
  );
}

export const Route = createRootRoute({
  head: ({ matches }) => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Ribbons & Riwaaz" },
      { name: "description", content: "Hand-wrapped hampers, bouquets, trousseau trays and return favours for shaadis, festivals and every celebration." },
    ],
    links: isStaffRoute(matches)
      ? [
          { rel: "preload", as: "font", type: "font/woff2", crossOrigin: "anonymous", href: geistFont },
          { rel: "stylesheet", href: staffCss },
        ]
      : [{ rel: "stylesheet", href: appCss }],
  }),
  component: Document,
  notFoundComponent: () => (
    <main style={{ maxWidth: 360, margin: "20vh auto", padding: 24, textAlign: "center", fontFamily: "system-ui, sans-serif" }}>
      <h1 style={{ fontSize: 20, fontWeight: 600 }}>Page not found</h1>
      <p style={{ opacity: 0.7 }}>It does not exist or has moved.</p>
      {/* A full load: both hosts share the route tree, and <Link to="/"> would show the storefront on the app host. */}
      <a href="/" style={{ textDecoration: "underline" }}>Back to the start</a>
    </main>
  ),
});
