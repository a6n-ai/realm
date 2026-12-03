import ported from "./ported-paths.json";

/**
 * Whether the TanStack Worker serves this path. One list for the links and the shim. An entry is one page; an entry ending
 * in "/*" is a page with one id segment. A parent being ported says nothing about its other children.
 */
export function isPortedPath(url: string): boolean {
  const path = url.split(/[?#]/)[0]!;
  return (ported as string[]).some((entry) => {
    if (!entry.endsWith("/*")) return path === entry;
    const base = entry.slice(0, -1);
    return path.startsWith(base) && path.length > base.length && !path.slice(base.length).includes("/");
  });
}
