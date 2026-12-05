// The Next pages and the shared components read query values as plain strings (?from=1700000000000). TanStack's
// default search handling JSON-parses values, turning that into a number and rewriting the URL with quotes, so the
// router uses plain strings instead.
export function parseSearch(searchStr: string): Record<string, string> {
  return Object.fromEntries(new URLSearchParams(searchStr));
}

export function stringifySearch(search: Record<string, unknown>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) if (value !== undefined && value !== null) params.set(key, String(value));
  const query = params.toString();
  return query ? `?${query}` : "";
}
