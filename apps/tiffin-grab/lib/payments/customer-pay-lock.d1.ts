import { randomUUID } from "node:crypto";
import { ValidationError } from "@foundry/commons";
import { acquireLease, releaseLease } from "@/lib/runtime/lease.d1";

// Longer than payByCard's worst case (about six Stripe calls at up to 30s each).
const LOCK_MS = 180_000;
export const PAY_IN_PROGRESS = "A payment is already in progress.";

/** One card charge flow per customer at a time, across checkout and the /me/pay page. A lease, so nothing is held across the Stripe call. */
export async function withCustomerPayLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  const key = `pay-lock:${userId}`;
  const owner = randomUUID();
  let got: boolean;
  try {
    got = await acquireLease(key, owner, LOCK_MS);
  } catch {
    throw new ValidationError("Card payments are busy, please try again.");
  }
  if (!got) throw new ValidationError(PAY_IN_PROGRESS);
  try {
    return await fn();
  } finally {
    await releaseLease(key, owner).catch(() => {});
  }
}
