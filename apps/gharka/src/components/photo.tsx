import type { ImgHTMLAttributes } from "react";

// A photo here with an .avif file beside it is served as AVIF, about half the weight, with the WebP for older phones.
// Replacing a .webp? Replace or delete its .avif too, or new phones keep the old picture.
const URLS = import.meta.glob<string>(["../assets/{home,plates}/*.{webp,avif}", "!../assets/plates/{c-68,c-75,c-82,cmpq}.webp"], { eager: true, query: "?url", import: "default" });
const TWINS = new Map(Object.keys(URLS).filter((path) => path.endsWith(".avif")).map((path) => [URLS[path.replace(/avif$/, "webp")], URLS[path]]));

/** The AVIF form of a src or srcSet; nothing when any file in it has none, such as a picture staff linked. */
export function avifOf(set: string | undefined) {
  if (!set) return;
  const twins = set.split(", ").map((part) => {
    const [url, ...width] = part.split(" ");
    const twin = TWINS.get(url);
    return twin && [twin, ...width].join(" ");
  });
  return twins.every(Boolean) ? twins.join(", ") : undefined;
}

export function Photo({ alt, src, srcSet, sizes, ...props }: ImgHTMLAttributes<HTMLImageElement> & { alt: string }) {
  const avif = avifOf(srcSet ?? (typeof src === "string" ? src : undefined));
  const img = <img alt={alt} src={src} srcSet={srcSet} sizes={sizes} {...props} />;
  if (!avif) return img;
  return (
    <picture className="contents">
      {/* hidden: inside a display:contents picture some browsers lay the source out as an empty grid item. */}
      <source type="image/avif" srcSet={avif} sizes={sizes} className="hidden" />
      {img}
    </picture>
  );
}
