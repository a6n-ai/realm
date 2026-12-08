/**
 * A super-admin's platform bypass is audited once per request per permission set, since one render checks many times
 * (prod logged ~850 rows a day from 2 people).
 * `seen` lives for one Worker request (onPlatformBypass in guards.tsx).
 */
export function shouldAuditBypass(
  seen: Set<string>,
  userId: string,
  perms: Record<string, string[]>,
): boolean {
  const key = `${userId}|${Object.keys(perms)
    .toSorted()
    .map((resource) => `${resource}:${perms[resource]!.toSorted().join(",")}`)
    .join(";")}`;
  if (seen.has(key)) return false;
  seen.add(key);
  return true;
}
