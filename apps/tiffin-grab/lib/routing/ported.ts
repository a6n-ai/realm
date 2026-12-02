import ported from "./ported-paths.json";

/** The paths the TanStack Worker serves, exact or as a prefix followed by "/". One list for the router, the links and the shim. */
export function isPortedPath(url: string): boolean {
  const path = url.split(/[?#]/)[0]!;
  return (ported as string[]).some((p) => path === p || path.startsWith(`${p}/`));
}
