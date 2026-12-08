// TanStack alias for `@opennextjs/cloudflare` (vite.config.mts): the bindings and ExecutionContext come from
// cloudflare:workers.
import { AsyncLocalStorage } from "node:async_hooks";
import { env, waitUntil } from "cloudflare:workers";
import { getRequest } from "@tanstack/react-start/server";

type Ctx = { waitUntil(promise: Promise<unknown>): void };
const outsideRequest: Ctx = { waitUntil };
const perRequest = new WeakMap<object, Ctx>();
const fetchKey = new AsyncLocalStorage<object>();

const ctxFor = (key: object): Ctx => {
  let c = perRequest.get(key);
  if (!c) perRequest.set(key, (c = { waitUntil }));
  return c;
};

/** So every getCloudflareContext() in one fetch sees the same ctx, even before TanStack sets up its request:
 * db/client.ts keys its client on it, and Workers refuse a socket used by another request. */
export function withRequestContext<T>(request: Request, fn: () => Promise<T>): Promise<T> {
  return fetchKey.run(request, fn);
}

export function getCloudflareContext(): { env: Record<string, unknown>; ctx: Ctx } {
  let key: object | undefined = fetchKey.getStore();
  if (!key) {
    try {
      key = getRequest();
    } catch {
      // Not inside a request (module load, tests): a shared object.
    }
  }
  return { env, ctx: key ? ctxFor(key) : outsideRequest };
}
