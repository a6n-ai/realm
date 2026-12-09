import { describe, expect, it } from "vitest";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { SITE_URL } from "@/lib/brand";
import { robotsTxt } from "../robots-txt";
import { sitemapXml } from "../sitemap-xml";

describe("robotsTxt", () => {
  it("writes each rule and the sitemap the way Next did", () => {
    const text = robotsTxt({ rules: { userAgent: "*", allow: "/", disallow: ["/a", "/b"] }, sitemap: "https://x.test/sitemap.xml" });
    expect(text).toBe("User-Agent: *\nAllow: /\nDisallow: /a\nDisallow: /b\n\nSitemap: https://x.test/sitemap.xml\n");
  });

  it("keeps the app's private areas closed and names its sitemap", () => {
    const text = robotsTxt(robots());
    for (const path of ["/dashboard", "/api", "/me"]) expect(text).toContain(`Disallow: ${path}\n`);
    expect(text).toContain(`Sitemap: ${SITE_URL}/sitemap.xml`);
  });
});

describe("sitemapXml", () => {
  it("escapes the url and drops absent fields", () => {
    const xml = sitemapXml([{ url: "https://x.test/a?b=1&c=2" }, { url: "https://x.test/", changeFrequency: "weekly", priority: 1 }]);
    expect(xml).toContain("<loc>https://x.test/a?b=1&amp;c=2</loc>");
    expect(xml).toContain("<changefreq>weekly</changefreq>\n<priority>1</priority>");
    expect(xml.match(/<priority>/g)).toHaveLength(1);
  });

  it("lists every public page under the site url", () => {
    const xml = sitemapXml(sitemap());
    expect(xml).toContain(`<loc>${SITE_URL}/classes</loc>`);
    expect(xml.match(/<url>/g)!.length).toBe(sitemap().length);
  });
});
