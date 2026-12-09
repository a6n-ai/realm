import type { Metadata } from "next";

type Tag = Record<string, string>;
type Image = string | URL | { url: string | URL };

const text = (v: unknown): string | undefined => (v === undefined || v === null ? undefined : String(v));
const list = <T>(v: T | T[] | null | undefined): T[] => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);
const imageUrl = (i: Image) => String(typeof i === "string" || i instanceof URL ? i : i.url);

function title(t: Metadata["title"]): string | undefined {
  if (!t) return undefined;
  if (typeof t === "string") return t;
  return "absolute" in t && t.absolute ? t.absolute : "default" in t ? t.default : undefined;
}

/** A Next `Metadata` (the subset buildMetadata returns) as TanStack head tags. */
export function metadataToHead(m: Metadata): { meta: Tag[]; links: Tag[] } {
  const meta: Tag[] = [];
  const add = (key: "name" | "property", name: string, content: unknown) => {
    const c = text(content);
    if (c !== undefined) meta.push({ [key]: name, content: c });
  };

  const t = title(m.title);
  if (t !== undefined) meta.push({ title: t });
  add("name", "description", m.description);

  const og = m.openGraph as (Record<string, unknown> & { images?: Image | Image[] }) | null | undefined;
  if (og) {
    add("property", "og:title", og.title);
    add("property", "og:description", og.description);
    add("property", "og:url", og.url);
    add("property", "og:site_name", og.siteName);
    add("property", "og:locale", og.locale);
    add("property", "og:type", og.type);
    for (const i of list(og.images)) add("property", "og:image", imageUrl(i));
  }

  const tw = m.twitter as (Record<string, unknown> & { images?: Image | Image[] }) | null | undefined;
  if (tw) {
    add("name", "twitter:card", tw.card);
    add("name", "twitter:title", tw.title);
    add("name", "twitter:description", tw.description);
    for (const i of list(tw.images)) add("name", "twitter:image", imageUrl(i));
  }

  const r = m.robots;
  if (typeof r === "string") add("name", "robots", r);
  else if (r) add("name", "robots", `${r.index === false ? "noindex" : "index"}, ${r.follow === false ? "nofollow" : "follow"}`);

  const canonical = m.alternates?.canonical;
  const links: Tag[] = canonical ? [{ rel: "canonical", href: String(canonical) }] : [];
  return { meta, links };
}
