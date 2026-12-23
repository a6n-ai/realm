import { sseResponse } from "@foundry/realtime/server";
import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { authorizeChannel } from "../../../lib/realtime/access";

export const Route = createFileRoute("/api/realtime/")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const channel = new URL(request.url).searchParams.get("channel");
        if (!channel) return new Response("Missing channel", { status: 400 });
        const grant = await authorizeChannel(env, request.headers, channel);
        if (!grant) return new Response("Forbidden", { status: 403 });
        return sseResponse(grant);
      },
    },
  },
});
