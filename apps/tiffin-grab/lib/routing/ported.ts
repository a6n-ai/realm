import ported from "./ported-paths.json";

/**
 * Whether the TanStack Worker serves this path. One list for the links and the shim. An entry is one page; a "*" segment
 * in it stands for one id. A parent being ported says nothing about its other children.
 */
export function isPortedPath(url: string): boolean {
  const parts = url.split(/[?#]/)[0]!.split("/");
  return (ported as string[]).some((entry) => {
    const want = entry.split("/");
    return want.length === parts.length && want.every((w, i) => (w === "*" ? parts[i] !== "" : w === parts[i]));
  });
}
