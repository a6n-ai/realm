import { CLAIM_LEASE_MS } from "@relay/engine";

export function claimLease(now: number): { status: "processing"; nextAttemptAt: number } {
  return { status: "processing", nextAttemptAt: now + CLAIM_LEASE_MS };
}

/**
 * Attempts count at claim time, so a row whose send kills the isolate still uses them up.
 * A reclaimed row with none left is failed instead of being sent again.
 */
export function splitExhausted<R extends { status: string; attempts: number }>(
  rows: R[],
  maxAttempts: number,
): { deliver: R[]; exhausted: R[] } {
  const exhausted = rows.filter((r) => r.status === "processing" && r.attempts >= maxAttempts);
  return { deliver: rows.filter((r) => !exhausted.includes(r)), exhausted };
}
