// Also what a shared package's `next/cache` resolves to (vite/next-aliases.ts).
// There is no data cache here, so a revalidation only refreshes the
// page that asked for the write (revalidation.ts).
const mark = () => (globalThis as { __xpMarkRevalidated?: () => void }).__xpMarkRevalidated?.();

export function revalidatePath(_path: string, _type?: "page" | "layout"): void {
  mark();
}
export function revalidateTag(_tag: string): void {
  mark();
}
