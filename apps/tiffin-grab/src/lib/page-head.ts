import { BRAND_NAME } from "@/lib/brand";
import { IMAGE, type PageText } from "@/lib/landing/meta";

/** The head tags Next writes for pageMeta(), with every URL on the public origin. */
export function pageHead({ title, description, path }: PageText, origin: string, share: { title: string; description: string; image: typeof IMAGE } = { title, description, image: IMAGE }) {
  // Next writes the front page's address without the slash.
  const url = path === "/" ? origin : `${origin}${path}`;
  const image = `${origin}${share.image.url}`;
  const named = (name: string, content: string) => ({ name, content });
  const property = (key: string, content: string) => ({ property: key, content });
  return {
    meta: [
      { title },
      named("description", description),
      property("og:title", share.title),
      property("og:description", share.description),
      property("og:url", url),
      property("og:site_name", BRAND_NAME),
      property("og:locale", "en_CA"),
      property("og:image", image),
      property("og:image:width", String(share.image.width)),
      property("og:image:height", String(share.image.height)),
      property("og:image:alt", share.image.alt),
      property("og:type", "website"),
      named("twitter:card", "summary_large_image"),
      named("twitter:title", share.title),
      named("twitter:description", share.description),
      named("twitter:image", image),
    ],
    links: [{ rel: "canonical", href: url }],
  };
}

/** A page's own stylesheets, after its head's other links, as Next orders them after the layout's. */
export function withSheets<H extends { links: { rel: string; href: string }[] }>(head: H, ...sheets: string[]) {
  return { ...head, links: [...head.links, ...sheets.map((href) => ({ rel: "stylesheet", href }))] };
}
