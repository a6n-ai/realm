import { signRealtimeToken } from "@foundry/realtime";
import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { getDb } from "../../../db/client";
import { authorizeChannel } from "../../../lib/realtime/access";
import { realtimeConfig } from "../../../lib/realtime/bus";
import { realtimeAllowed } from "../../../lib/realtime/limit";

export const Route = createFileRoute("/api/realtime/token")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const config = await realtimeConfig(env);
        if (!config) return new Response("Not found", { status: 404 });
        const channel = new URL(request.url).searchParams.get("channel");
        if (!channel) return new Response("Missing channel", { status: 400 });
        const grant = await authorizeChannel(env, request.headers, channel);
        if (!grant) return new Response("Forbidden", { status: 403 });
        if (!(await realtimeAllowed(getDb(env), "token", grant.userId))) return new Response("Too many requests", { status: 429 });
        const token = await signRealtimeToken(config.secret, grant);
        return Response.json({ url: config.url, token }, { headers: { "Cache-Control": "no-store" } });
      },
    },
  },
});
