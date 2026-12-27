import { env } from "cloudflare:workers";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";
import { depsFor } from "../deps";
import { readAny } from "../guarded.fns";
import { canSeeTab, type TabKey } from "./tabs";

/** Null for a viewer who may not see the tab; `fn` then never runs, so nothing is queried. */
export const readTab = <T>(tab: TabKey, fn: (db: CrmDb, org: string, actor: Actor) => Promise<T>) =>
  readAny(async (actor) => (canSeeTab(actor.permissions, tab) ? fn(depsFor(env).db, actor.organizationId, actor) : null));
