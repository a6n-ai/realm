/** The order flow draws its own bottom bar. */
export function pillVisible(pathname: string): boolean {
  return !(pathname === "/subscribe" || pathname.startsWith("/subscribe/"));
}
