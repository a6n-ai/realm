/** One load shared by every section that asks: `React.cache` does not memoise inside a TanStack server function. */
export function once<T>(load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | undefined;
  return () => (pending ??= load());
}
