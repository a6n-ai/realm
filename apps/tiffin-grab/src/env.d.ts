// Only the ambient declarations the TanStack build needs. Not `vite/client`: it declares image imports as strings and
// clashes with Next's StaticImageData types for the same imports, depending on file order.
declare module "*?url" {
  const url: string;
  export default url;
}

declare module "cloudflare:workers" {
  export const env: Record<string, unknown>;
  export function waitUntil(promise: Promise<unknown>): void;
}
