export const pct = (s: string | null): string => (s == null ? "—" : `${Number(s)}%`);

/** Short date range for the coupons list Window column, in the zone the editor round-trips. */
export function formatWindow(startsAt: number | null, expiresAt: number | null, tz: string): string {
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: tz, day: "numeric", month: "short", year: "numeric" });
  if (startsAt == null && expiresAt == null) return "Always";
  if (startsAt != null && expiresAt == null) return `From ${fmt.format(startsAt)}`;
  if (startsAt == null && expiresAt != null) return `Until ${fmt.format(expiresAt)}`;
  return `${fmt.format(startsAt as number)} – ${fmt.format(expiresAt as number)}`;
}
