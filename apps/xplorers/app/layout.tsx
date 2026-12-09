import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { ThemeProvider, THEME_STORAGE_KEY, themeInitScript } from "@foundry/themes";
import { SITE_NAME, SITE_PITCH, SITE_TAGLINE, SITE_URL } from "@/lib/brand";
import { buildMetadata } from "@/lib/seo";
import { InlineScript } from "@foundry/ui/inline-script";
import { AppNavigation } from "@/components/navigation-provider";
import "./globals.css";
import "./crm.css";

export const metadata: Metadata = {
  ...buildMetadata({
    title: `${SITE_NAME} · ${SITE_TAGLINE}`,
    description: SITE_PITCH,
    path: "/",
  }),
  metadataBase: new URL(SITE_URL),
};

const THEME_BOOT = `(function(){try{var k="${THEME_STORAGE_KEY}";if(!localStorage.getItem(k)){}}catch(e){}})();${themeInitScript}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <head>
        {/* Text follows the OS text size: every font size is rem on the shared scale (@foundry/themes tokens.css). */}
        <meta name="text-scale" content="scale" />
        <InlineScript html={THEME_BOOT} />
      </head>
      <body>
        <ThemeProvider>
          <AppNavigation>{children}</AppNavigation>
        </ThemeProvider>
      </body>
    </html>
  );
}
