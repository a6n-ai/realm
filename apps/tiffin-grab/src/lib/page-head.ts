import { BRAND_NAME } from "@/lib/brand";
import { IMAGE, type PageText } from "@/lib/landing/meta";

/** The head tags Next writes for pageMeta(), with every URL on the public origin. */
export function pageHead({ title, description, path }: PageText, origin: string) {
  const url = `${origin}${path}`;
  const image = `${origin}${IMAGE.url}`;
  const named = (name: string, content: string) => ({ name, content });
  const property = (key: string, content: string) => ({ property: key, content });
  return {
    meta: [
      { title },
      named("description", description),
      property("og:title", title),
      property("og:description", description),
      property("og:url", url),
      property("og:site_name", BRAND_NAME),
      property("og:locale", "en_CA"),
      property("og:image", image),
      property("og:image:width", String(IMAGE.width)),
      property("og:image:height", String(IMAGE.height)),
      property("og:image:alt", IMAGE.alt),
      property("og:type", "website"),
      named("twitter:card", "summary_large_image"),
      named("twitter:title", title),
      named("twitter:description", description),
      named("twitter:image", image),
    ],
    links: [{ rel: "canonical", href: url }],
  };
}
