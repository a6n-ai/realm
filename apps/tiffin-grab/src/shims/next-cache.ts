// Replaces `next/cache` in the TanStack build (alias in vite.config.mts; deleted in the final phase).
// The TanStack pages keep no Next data cache, so a revalidation only has to refresh the page that asked for the write
// (see revalidation.ts). Invalidating the old Next app's caches is not needed once this build replaces it.
const mark = () => (globalThis as { __tgMarkRevalidated?: () => void }).__tgMarkRevalidated?.();

export function revalidatePath(_path: string, _type?: "page" | "layout"): void {
  mark();
}
export function revalidateTag(_tag: string): void {
  mark();
}
