import handler from "@tanstack/react-start/server-entry";
import { WorkerEntrypoint } from "cloudflare:workers";
import { getDb } from "./db/client";
import type { Env } from "./env";
import { refuseBody } from "./lib/body-limit";
import { throughEdgeCache } from "./edge-cache";
import { refusedOnPublicHost } from "./lib/hosts";
import { type AudienceRequest, resolveAudience } from "./lib/campaigns/audience";
import { consumeOutbox, flushOutbox, type OutboxMessage } from "./lib/notify/flush";

// Relay reads campaign audiences through this entrypoint, bound on Relay's side; nothing else calls it.
export class RelayAudience extends WorkerEntrypoint<Env> {
  resolveAudience(request: AudienceRequest) {
    return resolveAudience(getDb(this.env), request);
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(request.url);
    if (refusedOnPublicHost(url)) return new Response("Not found", { status: 404 });
    const refused = refuseBody(request);
    if (refused) return refused;
    const response = await throughEdgeCache(request, ctx, (inner) => handler.fetch(inner));
    // Mail queued by this request goes out now; the cron is for retries. Realtime calls (typing, presence) queue none.
    if (request.method === "POST" && !url.pathname.startsWith("/api/realtime/")) ctx.waitUntil(flushOutbox(env));
    return response;
  },
  async queue(batch: MessageBatch<OutboxMessage>, env: Env) {
    await consumeOutbox(batch, env);
  },
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(flushOutbox(env, { reminders: true }));
  },
};
