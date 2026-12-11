import handler from "@tanstack/react-start/server-entry";
import type { Env } from "./env";
import { refusedOnPublicHost } from "./lib/hosts";
import { flushOutbox } from "./lib/notify/flush";

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    if (refusedOnPublicHost(new URL(request.url))) return new Response("Not found", { status: 404 });
    const response = await handler.fetch(request);
    // Mail queued by this request goes out now; the cron is for retries.
    if (request.method === "POST") ctx.waitUntil(flushOutbox(env));
    return response;
  },
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(flushOutbox(env));
  },
};
