import ogImage from "../assets/og.jpg";

export const PUBLIC_PATHS = ["/", "/plans", "/plan", "/dishes", "/menu", "/about", "/privacy", "/terms"] as const;

// `<` is escaped so a name typed by staff cannot close the script tag.
export const structuredData = (data: object) => ({ type: "application/ld+json", children: JSON.stringify({ "@context": "https://schema.org", ...data }).replace(/</g, "\\u003c") });

/** A trail for search results: ["Dishes", "/dishes"] then ["Dal", "/dishes/dal"]. */
export const breadcrumbs = (publicUrl: string, trail: [string, string][]) =>
  structuredData({
    "@type": "BreadcrumbList",
    itemListElement: trail.map(([name, path], i) => ({ "@type": "ListItem", position: i + 1, name, item: new URL(path, publicUrl).href })),
  });

export function pageHead({ title, description, path, publicUrl }: { title: string; description: string; path: string; publicUrl: string }) {
  // Link previews need absolute URLs.
  const url = new URL(path, publicUrl).href;
  return {
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:type", content: "website" },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:url", content: url },
      { property: "og:image", content: new URL(ogImage, publicUrl).href },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [{ rel: "canonical", href: url }],
  };
}
