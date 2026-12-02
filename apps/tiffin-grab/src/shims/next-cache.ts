// Replaces `next/cache` in the TanStack build (alias in vite.config.mts; deleted in the final phase).
// The TanStack pages keep no Next data cache, so there is nothing to invalidate here yet. Plan 2c makes a write in
// this Worker invalidate the pages the old Next app cached.
export function revalidatePath(_path: string, _type?: "page" | "layout"): void {}
export function revalidateTag(_tag: string): void {}
