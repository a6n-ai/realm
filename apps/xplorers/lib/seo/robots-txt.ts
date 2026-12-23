import type { MetadataRoute } from "next";

const list = (value: string | string[] | undefined) => (value === undefined ? [] : Array.isArray(value) ? value : [value]);

/** app/robots.ts output as text, in the layout Next wrote: the Worker build has no metadata routes. */
export function robotsTxt(robots: MetadataRoute.Robots): string {
  const blocks = (Array.isArray(robots.rules) ? robots.rules : [robots.rules]).map((rule) =>
    [
      ...list(rule.userAgent ?? "*").map((ua) => `User-Agent: ${ua}`),
      ...list(rule.allow).map((path) => `Allow: ${path}`),
      ...list(rule.disallow).map((path) => `Disallow: ${path}`),
    ].join("\n"),
  );
  const sitemaps = list(robots.sitemap).map((url) => `Sitemap: ${url}`);
  return `${[...blocks, ...(sitemaps.length ? [sitemaps.join("\n")] : [])].join("\n\n")}\n`;
}
