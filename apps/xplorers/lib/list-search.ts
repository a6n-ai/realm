export type ListSearch = Record<string, string | undefined>;

// FacetDef's options may hold an icon (a ReactNode), which a loader cannot send; these facets use none.
export type PlainFacet =
  | { kind: "pills"; field: string; label: string; options: { value: string; label: string }[] }
  | { kind: "dateRange"; field: string; label: string }
  | { kind: "search"; fields: string[] };

const BASE = ["q", "from", "to", "sort", "dir", "page", "size"];

/** The URL keys a list reads (its facet fields plus search, dates, sort and paging), as short strings; anything else is dropped. */
export function listSearch(...facets: string[]) {
  const keys = [...BASE, ...facets];
  return (raw: unknown): ListSearch => {
    const s = (raw ?? {}) as Record<string, unknown>;
    const out: ListSearch = {};
    for (const key of keys) if (typeof s[key] === "string") out[key] = (s[key] as string).slice(0, 200);
    return out;
  };
}
