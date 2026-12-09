// TanStack alias for `@/lib/runtime/request-cache` (vite.config.mts): React's cache() does nothing in this server build.
import { getRequest } from "@tanstack/react-start/server";
import { getCloudflareContext } from "@/lib/runtime/cloudflare-context";

type Node = Map<unknown, unknown>;
const memos = new WeakMap<object, Node>();
const RESULT = Symbol("result");

/** This fetch's memo. None outside a request, for a write, or for an API route (Next memoises neither there either). */
function requestMemo(): Node | undefined {
  let request: Request;
  try {
    request = getRequest();
  } catch {
    return;
  }
  if ((request.method !== "GET" && request.method !== "HEAD") || new URL(request.url).pathname.startsWith("/api/")) return;
  // With a request in hand this is that fetch's own object, never the shared outside-request one.
  const { ctx } = getCloudflareContext();
  let memo = memos.get(ctx);
  if (!memo) memos.set(ctx, (memo = new Map()));
  return memo;
}

export function cache<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const cached = (...args: A): R => {
    let node = requestMemo();
    if (!node) return fn(...args);
    for (const key of [cached, ...args]) {
      let next = node.get(key) as Node | undefined;
      if (!next) node.set(key, (next = new Map()));
      node = next;
    }
    if (node.has(RESULT)) return node.get(RESULT) as R;
    const result = fn(...args);
    node.set(RESULT, result);
    const entry = node;
    if (result instanceof Promise) result.catch(() => entry.delete(RESULT));
    return result;
  };
  return cached;
}
