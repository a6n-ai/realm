// What `next` used to declare for us: import.meta.glob, side-effect imports of server-only and stylesheets, and the
// { src, width, height } a static image import gives (vite/static-images.ts builds it).
/// <reference types="vite/types/importMeta.d.ts" />
declare module "server-only";
declare module "*.css";
declare module "*.png" { const image: import("@/lib/web/image").StaticImageData; export default image; }
declare module "*.jpg" { const image: import("@/lib/web/image").StaticImageData; export default image; }
declare module "*.jpeg" { const image: import("@/lib/web/image").StaticImageData; export default image; }
declare module "*.webp" { const image: import("@/lib/web/image").StaticImageData; export default image; }
declare module "*.avif" { const image: import("@/lib/web/image").StaticImageData; export default image; }
declare module "*.gif" { const image: import("@/lib/web/image").StaticImageData; export default image; }
declare module "*.svg" { const image: import("@/lib/web/image").StaticImageData; export default image; }
