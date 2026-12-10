import ogImage from "../assets/og.jpg";

export const PUBLIC_PATHS = ["/", "/plan", "/menu", "/about", "/privacy", "/terms"] as const;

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
