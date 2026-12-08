import localFont from "next/font/local";

// Own module, not app/fonts.ts: next/font preloads per importing module, so only dashboard routes preload
// this Geist file. Without the preload the admin shell paints in the fallback face first.
export const geistSansAdmin = localFont({
  src: "../../../node_modules/geist/dist/fonts/geist-sans/Geist-Variable.woff2",
  variable: "--font-geist-sans",
  weight: "100 900",
  preload: true,
});
