/** The deliveries hub is /me now; old bookmarks and emails keep their whole query. */
export function deliveriesTarget(search: Record<string, unknown>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(search)) for (const x of [v].flat()) if (x != null) p.append(k, String(x));
  const qs = p.toString();
  return qs ? `/me?${qs}` : "/me";
}

/** Dish picking lives in the deliveries hub's Pick meals sheet. */
export const mealsTarget = (date: string | undefined) => (date ? `/me?action=pick&trip=${encodeURIComponent(date)}` : "/me?action=pick");
