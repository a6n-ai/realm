import { BRAND_NAME, SITE_DESCRIPTION } from "@/lib/brand";
import { IMAGE, type PageText } from "@/lib/landing/meta";
import { breadcrumbJsonLd, jsonLdScript } from "@/lib/landing/business-jsonld";

export function pageHead({ title, description, path }: PageText, origin: string, share: { title: string; description: string; image: typeof IMAGE } = { title, description, image: IMAGE }) {
  // Next writes the front page's address without the slash; kept the same.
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

export function withSheets<H extends { links: { rel: string; href: string }[] }>(head: H, ...sheets: string[]) {
  return { ...head, links: [...head.links, ...sheets.map((href) => ({ rel: "stylesheet", href }))] };
}

/** Adds a BreadcrumbList to a page's head, for pages whose view renders no schema of its own (the policies). */
export function withBreadcrumb<H extends object>(head: H, origin: string, name: string, path: string) {
  return { ...head, scripts: [{ type: "application/ld+json", children: jsonLdScript(breadcrumbJsonLd(origin, name, path)) }] };
}

export function notFoundHead(origin: string) {
  const title = `Page not found | ${BRAND_NAME}`;
  const property = (key: string, content: string) => ({ property: key, content });
  const named = (name: string, content: string) => ({ name, content });
  const alt = `${IMAGE.alt} An illustrated steel tiffin beside a kitchen board.`;
  return {
    meta: [
      { title },
      named("description", SITE_DESCRIPTION),
      named("robots", "noindex"),
      property("og:title", title),
      property("og:description", SITE_DESCRIPTION),
      property("og:image", `${origin}${IMAGE.url}`),
      property("og:image:type", "image/png"),
      property("og:image:width", String(IMAGE.width)),
      property("og:image:height", String(IMAGE.height)),
      property("og:image:alt", alt),
      named("twitter:card", "summary_large_image"),
      named("twitter:title", title),
      named("twitter:description", SITE_DESCRIPTION),
      named("twitter:image", `${origin}/twitter-image.png`),
      named("twitter:image:alt", alt),
      named("twitter:image:type", "image/png"),
      named("twitter:image:width", String(IMAGE.width)),
      named("twitter:image:height", String(IMAGE.height)),
    ],
  };
}
