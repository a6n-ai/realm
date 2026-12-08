import { describe, expect, it } from "vitest";
import { sitemapXml } from "../sitemap-xml";

describe("sitemap xml", () => {
  it("renders the urlset Next renders, with ampersands escaped", () => {
    expect(
      sitemapXml([
        { url: "https://tiffingrab.ca/", changeFrequency: "daily", priority: 1 },
        { url: "https://tiffingrab.ca/pricing/a&b", changeFrequency: "weekly", priority: 0.7 },
      ]),
    ).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
        "<url>\n<loc>https://tiffingrab.ca/</loc>\n<changefreq>daily</changefreq>\n<priority>1</priority>\n</url>\n" +
        "<url>\n<loc>https://tiffingrab.ca/pricing/a&amp;b</loc>\n<changefreq>weekly</changefreq>\n<priority>0.7</priority>\n</url>\n" +
        "</urlset>\n",
    );
  });
});
