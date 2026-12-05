/* eslint-disable @next/next/no-img-element -- this shim is the img the Next component would render */
// Replaces `next/image` in the TanStack build (alias in vite.config.mts; deleted in the final phase).
import type { CSSProperties, ImgHTMLAttributes } from "react";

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

export default function Image({ src, alt, fill, priority, quality: _q, placeholder: _p, blurDataURL: _b, unoptimized: _u, loader: _l, style, ...rest }: Props) {
  const fillStyle: CSSProperties = fill ? { position: "absolute", inset: 0, width: "100%", height: "100%" } : {};
  // An imported picture knows its size, so the page holds its place before it loads, as Next's does.
  const size = typeof src === "string" || fill || rest.width || rest.height ? {} : { width: src.width, height: src.height };
  return <img {...size} src={typeof src === "string" ? src : src.src} alt={alt ?? ""} loading={priority ? "eager" : "lazy"} style={{ ...fillStyle, ...style }} {...rest} />;
}
