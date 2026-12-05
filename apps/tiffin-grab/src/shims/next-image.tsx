/* eslint-disable @next/next/no-img-element -- this shim is the img the Next component would render */
// Replaces `next/image` in the TanStack build (alias in vite.config.mts; deleted in the final phase).
import type { CSSProperties, ImgHTMLAttributes } from "react";
import { localSource, QUALITY, WIDTHS } from "../../cloudflare/image.js";

type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> & {
  src: string | { src: string; width?: number; height?: number };
  fill?: boolean;
  priority?: boolean;
  quality?: number;
  placeholder?: string;
  blurDataURL?: string;
  unoptimized?: boolean;
  loader?: unknown;
};

const resized = (src: string, width: number) => `/_next/image?url=${encodeURIComponent(src)}&w=${width}&q=${QUALITY}`;
const atLeast = (width: number) => WIDTHS.find((w) => w >= width) ?? WIDTHS[WIDTHS.length - 1]!;

/** As next/image: every width when the layout decides the size, otherwise the shown width and twice that. */
function sources(src: string, width: number | undefined, anyWidth: boolean, sizes: string | undefined) {
  if (!localSource(src) || src.endsWith(".svg")) return { src };
  if (anyWidth || sizes) return { src: resized(src, WIDTHS[WIDTHS.length - 1]!), srcSet: WIDTHS.map((w) => `${resized(src, w)} ${w}w`).join(", "), sizes: sizes ?? "100vw" };
  if (!width) return { src };
  const [one, two] = [atLeast(width), atLeast(width * 2)];
  return { src: resized(src, two), srcSet: `${resized(src, one)} 1x, ${resized(src, two)} 2x` };
}

export default function Image({ src, alt, fill, priority, quality: _q, placeholder: _p, blurDataURL: _b, unoptimized, loader: _l, style, sizes, ...rest }: Props) {
  const fillStyle: CSSProperties = fill ? { position: "absolute", inset: 0, width: "100%", height: "100%" } : {};
  // An imported picture knows its size, so the page holds its place before it loads, as Next's does.
  const size = typeof src === "string" || fill || rest.width || rest.height ? {} : { width: src.width, height: src.height };
  const url = typeof src === "string" ? src : src.src;
  const shown = Number(rest.width ?? (typeof src === "string" ? 0 : src.width)) || undefined;
  const made = unoptimized ? { src: url, sizes } : sources(url, shown, !!fill, sizes);
  return <img {...size} {...made} alt={alt ?? ""} loading={priority ? "eager" : "lazy"} style={{ ...fillStyle, ...style }} {...rest} />;
}
