// The Worker's getCloudflareContext (lib/runtime/cloudflare-context.ts): the bindings and ExecutionContext come from
// cloudflare:workers. src/server.ts imports this, so it is registered before any request.
import { AsyncLocalStorage } from "node:async_hooks";
import { env, waitUntil } from "cloudflare:workers";
import { getRequest } from "@tanstack/react-start/server";
import { configureBackground } from "@foundry/cloud/background";
import { provideCloudflareContext, type CloudflareContext } from "@/lib/runtime/cloudflare-context";

type Ctx = CloudflareContext["ctx"];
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

// runInBackground work outlives the response only through this waitUntil.
configureBackground(waitUntil);

provideCloudflareContext(() => {
  let key: object | undefined = fetchKey.getStore();
  if (!key) {
    try {
      key = getRequest();
    } catch {
      // Not inside a request (module load, tests): a shared object.
    }
  }
  return { env, ctx: key ? ctxFor(key) : outsideRequest };
});
