// Replaces `@opennextjs/cloudflare` in the TanStack build (alias in vite.config.mts; deleted in the final phase).
// db/client.ts, lib/auth/guards.tsx and lib/runtime/cf-env.ts call getCloudflareContext() for the bindings and the
// request's ExecutionContext; here both come from cloudflare:workers.
import { env, waitUntil } from "cloudflare:workers";
import { getRequest } from "@tanstack/react-start/server";

type Ctx = { waitUntil(promise: Promise<unknown>): void };
const ctx: Ctx = { waitUntil };
const perRequest = new WeakMap<object, Ctx>();
const outsideRequest: Ctx = { waitUntil };

/** One ctx object per request: db/client.ts keys its per-request database client on it (Workers forbid sharing a socket across requests). */
export function getCloudflareContext(): { env: Record<string, unknown>; ctx: Ctx } {
  let request: Request | null = null;
  try {
    request = getRequest();
  } catch {
    // Not inside a request (module load, tests): a shared object.
  }
  if (!request) return { env, ctx: outsideRequest };
  let c = perRequest.get(request);
  if (!c) perRequest.set(request, (c = { ...ctx }));
  return { env, ctx: c };
}
