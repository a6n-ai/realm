import type { MetadataRoute } from "next";

const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** The sitemap as Next writes app/sitemap.ts, for the build that has no metadata routes. */
export function sitemapXml(entries: MetadataRoute.Sitemap): string {
  const urls = entries.map(
    (e) => `<url>\n<loc>${escape(e.url)}</loc>\n${e.changeFrequency ? `<changefreq>${e.changeFrequency}</changefreq>\n` : ""}${typeof e.priority === "number" ? `<priority>${e.priority}</priority>\n` : ""}</url>\n`,
  );
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("")}</urlset>\n`;
}
