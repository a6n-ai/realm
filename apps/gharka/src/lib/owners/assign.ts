// TiffinGrab's three ways to hand out new work, as a pure function.
export const STRATEGIES = ["creator", "round_robin", "percentage"] as const;
export type Strategy = (typeof STRATEGIES)[number];
export type PoolMember = { userId: string; weight: number };

/** The next owner from `pool`, or null to leave the work with whoever made it. `roll` is in [0, 1). */
export function pickAssignee(strategy: Strategy, pool: readonly PoolMember[], cursor: string | null, roll: number): string | null {
  if (strategy === "creator" || !pool.length) return null;
  const sorted = [...pool].sort((a, b) => a.userId.localeCompare(b.userId));
  if (strategy === "round_robin") {
    // The first id after the last pick, so removing that person does not restart the turn.
    return (sorted.find((m) => cursor === null || m.userId.localeCompare(cursor) > 0) ?? sorted[0]).userId;
  }
  const total = sorted.reduce((sum, m) => sum + m.weight, 0);
  let seen = 0;
  for (const m of sorted) {
    seen += m.weight;
    if (roll * total < seen) return m.userId;
  }
  return sorted[sorted.length - 1].userId;
}
