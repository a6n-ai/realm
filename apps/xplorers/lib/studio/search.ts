export type StudioSearch = Record<string, string | undefined>;

const KEYS = ["q", "category", "published", "from", "to", "sort", "dir", "page", "size", "view", "date"] as const;

/** The URL keys the class and session lists and the calendar read, as short strings; anything else is dropped. */
export function studioSearch(raw: unknown): StudioSearch {
  const s = (raw ?? {}) as Record<string, unknown>;
  const out: StudioSearch = {};
  for (const key of KEYS) if (typeof s[key] === "string") out[key] = (s[key] as string).slice(0, 200);
  return out;
}
