import { createRootRoute, ErrorComponent, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { ThemeProvider, themeInitScript } from "@foundry/themes";
import { InlineScript } from "@foundry/ui/inline-script";
import { Toaster } from "@foundry/ui/toast";
import appCss from "@/app/styles/app.css?url";
import { geistMono, geistPixelCircle, geistSans } from "@/app/fonts";
import fontsCss from "../shims/fonts.css?url";
import { isForbiddenError } from "../shims/next-navigation";

export const Route = createRootRoute({
  head: () => ({
    meta: [{ charSet: "utf-8" }, { name: "viewport", content: "width=device-width, initial-scale=1" }, { title: "TiffinGrab" }],
    links: [
      { rel: "stylesheet", href: fontsCss },
      { rel: "stylesheet", href: appCss },
    ],
  }),
  errorComponent: ({ error }) =>
    isForbiddenError(error) ? (
      <main className="mx-auto grid max-w-sm gap-2 p-6 text-center">
        <h1 className="text-xl font-semibold">No access</h1>
        <p>Your account cannot open this page.</p>
      </main>
    ) : (
      <ErrorComponent error={error} />
    ),
  component: () => (
    // The fonts, theme and toasts the Next root layout provides; its public-site extras arrive with those pages.
    <html lang="en" suppressHydrationWarning className={`tg-font-poppins ${geistSans.variable} ${geistMono.variable} ${geistPixelCircle.variable} h-full antialiased`}>
      {/* eslint-disable-next-line @next/next/no-head-element -- TanStack renders the document; the Next head rule does not apply */}
      <head>
        <InlineScript html={themeInitScript} />
        <HeadContent />
      </head>
      <body className="flex min-h-full flex-col">
        <ThemeProvider>
          <Outlet />
          <Toaster />
        </ThemeProvider>
        <Scripts />
      </body>
    </html>
  ),
});
