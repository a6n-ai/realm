// Replaces `@opennextjs/cloudflare` in the TanStack build (alias in vite.config.mts; deleted in the final phase).
// db/client.ts, lib/auth/guards.tsx and lib/runtime/cf-env.ts call getCloudflareContext() for the bindings and the
// request's ExecutionContext; here both come from cloudflare:workers.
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

/**
 * Runs one `fetch` so every getCloudflareContext() inside it, including work before TanStack has set up its request (the
 * front door's organization lookup), sees the same ctx. db/client.ts keys its per-request database client on that
 * object, and Workers refuse a socket used by a different request.
 */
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
