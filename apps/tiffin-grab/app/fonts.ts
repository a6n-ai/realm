import localFont from "@/lib/web/font";

// Same file as `geist/font/pixel`, redeclared with preload: false. The package's exports preload every face
// (importing GeistPixelCircle pulled in all five pixel fonts), so the public home page preloaded ~300 KB of
// dashboard-only fonts that raced the render-blocking CSS. It is scoped to .crm-app and still loads on first use.
// next/font options must be literals, hence the repeated fallback list.

export const geistPixelCircle = localFont({
  src: "../node_modules/geist/dist/fonts/geist-pixel/GeistPixel-Circle.woff2",
  variable: "--font-geist-pixel-circle",
  weight: "500",
  adjustFontFallback: false,
  fallback: ["ui-monospace", "SFMono-Regular", "Roboto Mono", "Menlo", "Monaco", "Liberation Mono", "DejaVu Sans Mono", "Courier New", "monospace"],
  preload: false,
});
