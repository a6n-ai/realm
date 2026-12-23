import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import appCss from "../styles.css?url";

// Runs before first paint so a saved dark theme never flashes light.
const themeBoot = `try{document.documentElement.dataset.theme=localStorage.getItem("rr-theme")==="dark"?"dark":"light"}catch(e){}`;

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Ribbons & Riwaaz" },
      { name: "description", content: "Hand-wrapped hampers, bouquets, trousseau trays and return favours for shaadis, festivals and every celebration." },
    ],
    links: [{ rel: "stylesheet", href: appCss }],
  }),
  component: () => (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBoot }} />
        <HeadContent />
      </head>
      <body>
        <Outlet />
        <Scripts />
      </body>
    </html>
  ),
});
