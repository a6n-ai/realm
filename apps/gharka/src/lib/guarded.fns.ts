import { createGuard } from "@foundry/commons/guard";
import { getRequestHeaders, setResponseStatus } from "@tanstack/react-start/server";
import { env } from "cloudflare:workers";
import { type Actor, requireActor } from "./auth/actor";
import type { Permission } from "./auth/permissions";
import { evictPublicCatalogue } from "./catalog/public-cache";

type Need = { permission?: Permission; write?: boolean };

// A known error keeps its status and message, anything else is a 500 with no detail for the browser.
const shared = {
  setStatus: setResponseStatus,
  onFailure: (_sent: Error, status: number, cause: unknown) => {
    if (status >= 500) console.error("internal error", cause);
  },
};

const guard = createGuard<Need, Actor>({ actor: (need) => requireActor(env, getRequestHeaders(), need), ...shared });

// A read the actor may not make is null, and the page renders DeniedState with status 200.
export const read = <T>(permission: Permission, fn: (actor: Actor) => Promise<T>) => guard.read({ permission }, fn);
// Any member of the active organisation.
export const readAny = <T>(fn: (actor: Actor) => Promise<T>) => guard.read({}, fn);
// Writes that change what the public dish list shows (dishes, recipes, plans, sizes, settings). Evicted even when the write throws part-way.
const CHANGES_CATALOGUE = new Set<Permission>(["kitchen:update", "settings:update"]);
export const refusing: typeof guard.refuse = (need, fn, expected) =>
  guard.refuse(
    need,
    async (actor) => {
      try {
        return await fn(actor);
      } finally {
        if (need.write && need.permission && CHANGES_CATALOGUE.has(need.permission)) await evictPublicCatalogue();
      }
    },
    expected,
  );
export const { fail } = guard;

export const WRITE = (permission: Permission) => ({ permission, write: true });

// No sign-in: the caller's own input is the credential. Failures are reported like every other guard's.
const visitor = createGuard<Need, null>({ actor: async () => null, ...shared });
export const open = <T>(fn: () => Promise<T>) => visitor.run({}, fn);
