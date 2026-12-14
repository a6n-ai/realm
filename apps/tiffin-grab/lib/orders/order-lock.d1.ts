import { acquireLease, releaseLease, renewLease } from "@/lib/runtime/lease.d1";

const TTL_MS = 30_000;
const WAIT_MS = 10_000;
const POLL_MS = 40;

export class OrderBusyError extends Error {
  constructor() { super("This order is being changed right now. Try again in a moment."); }
}

/** Waits for the lease `key`, runs `fn` holding it, releases it. `still()` renews the lease and says whether it is still ours. */
export async function withLease<T>(key: string, fn: (still: () => Promise<boolean>) => Promise<T>): Promise<T> {
  const holder = crypto.randomUUID();
  const until = Date.now() + WAIT_MS;
  while (!(await acquireLease(key, holder, TTL_MS))) {
    if (Date.now() >= until) throw new OrderBusyError();
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
  try {
    return await fn(() => renewLease(key, holder, TTL_MS));
  } finally {
    await releaseLease(key, holder).catch(() => {});
  }
}

/**
 * Serialises every writer of one order's deliveries (the Postgres advisory lock). D1 has no interactive transaction, so `fn` must read
 * under the lock, work out its writes, and commit them as ONE atomic batch. `still()` renews the lease and says whether it is
 * still ours: call it before committing a long computation, and abandon the write when it is false.
 */
export const withOrderLock = <T>(orderId: string, fn: (still: () => Promise<boolean>) => Promise<T>): Promise<T> => withLease(`order:${orderId}`, fn);
