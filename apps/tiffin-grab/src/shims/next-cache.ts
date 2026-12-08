// TanStack alias for `next/cache` (vite.config.mts). There is no data cache here, so a revalidation only refreshes the
// page that asked for the write (revalidation.ts).
const mark = () => (globalThis as { __tgMarkRevalidated?: () => void }).__tgMarkRevalidated?.();

export function revalidatePath(_path: string, _type?: "page" | "layout"): void {
  mark();
}
export function revalidateTag(_tag: string): void {
  mark();
}
