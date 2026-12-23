/* eslint-disable @next/next/no-img-element -- this shim is the img the Next component would render */
// What `next/image` resolves to (vite/next-aliases.ts). A plain img: there is no resizing endpoint (decision D3).
import type { CSSProperties, ImgHTMLAttributes } from "react";

export type StaticImageData = { src: string; width: number; height: number; blurDataURL?: string };

type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> & {
  src: string | { src: string; width?: number; height?: number };
  fill?: boolean;
  priority?: boolean;
  preload?: boolean;
  quality?: number;
  placeholder?: string;
  blurDataURL?: string;
  unoptimized?: boolean;
  loader?: unknown;
};

export default function Image({ src, alt, fill, priority, preload, quality: _q, placeholder: _p, blurDataURL: _b, unoptimized: _u, loader: _l, style, ...rest }: Props) {
  const fillStyle: CSSProperties = fill ? { position: "absolute", inset: 0, width: "100%", height: "100%" } : {};
  // An imported picture knows its size, so the page holds its place.
  const size = typeof src === "string" || fill || rest.width || rest.height ? {} : { width: src.width, height: src.height };
  return <img {...size} src={typeof src === "string" ? src : src.src} alt={alt ?? ""} loading={priority || preload ? "eager" : "lazy"} style={{ ...fillStyle, ...style }} {...rest} />;
}
