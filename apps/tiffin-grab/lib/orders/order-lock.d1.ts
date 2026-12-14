import { acquireLease, releaseLease, renewLease } from "@/lib/runtime/lease.d1";

const TTL_MS = 30_000;
const WAIT_MS = 10_000;
const POLL_MS = 40;

export class OrderBusyError extends Error {
  constructor() { super("This order is being changed right now. Try again in a moment."); }
}

/** Waits for the lease `key`, runs `fn` holding it, releases it. `still()` renews the lease and says whether it is still ours. */
export type Fence = { sql: string; params: unknown[] };

/**
 * `fence` is a batch statement that aborts the whole batch (integer overflow) unless this holder still owns the lease: put it first in
 * the commit, so a stalled isolate whose lease lapsed cannot write after another holder took over.
 */
export async function withLease<T>(key: string, fn: (still: () => Promise<boolean>, fence: Fence) => Promise<T>): Promise<T> {
  const holder = crypto.randomUUID();
  const until = Date.now() + WAIT_MS;
  while (!(await acquireLease(key, holder, TTL_MS))) {
    if (Date.now() >= until) throw new OrderBusyError();
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
  try {
    const fence: Fence = {
      sql: `SELECT CASE WHEN EXISTS (SELECT 1 FROM runtime_leases WHERE key = ?1 AND holder = ?2 AND expires_at >= cast(unixepoch('subsec') * 1000 as integer)) THEN 1 ELSE abs(-9223372036854775808) END`,
      params: [key, holder],
    };
    return await fn(() => renewLease(key, holder, TTL_MS), fence);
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
