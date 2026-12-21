import { createFileRoute } from "@tanstack/react-router";
import { env, waitUntil } from "cloudflare:workers";
import { getDb } from "../../../db/client";
import { checkCustomerOrigin } from "../../../lib/auth/actor";
import { authorizeChannel } from "../../../lib/realtime/access";
import { realtimeBus } from "../../../lib/realtime/bus";
import { realtimeAllowed } from "../../../lib/realtime/limit";

export const Route = createFileRoute("/api/realtime/typing")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        // Other a6n.ai subdomains are same-site, so the cookie alone does not stop their POSTs.
        try {
          checkCustomerOrigin(env, request.headers);
        } catch {
          return new Response("Forbidden", { status: 403 });
        }
        if (Number(request.headers.get("content-length") ?? 0) > 4096) return new Response("Payload too large", { status: 413 });
        const body = (await request.json().catch(() => null)) as { channel?: unknown; typing?: unknown } | null;
        if (!body || typeof body.channel !== "string" || !body.channel) return new Response("Missing channel", { status: 400 });
        if (body.channel.length > 200) return new Response("Channel too long", { status: 400 });
        const grant = await authorizeChannel(env, request.headers, body.channel);
        if (!grant) return new Response("Forbidden", { status: 403 });
        if (!(await realtimeAllowed(getDb(env), "typing", grant.userId))) return new Response("Too many requests", { status: 429 });
        const event = { type: "typing", userId: grant.userId, role: grant.role, typing: Boolean(body.typing) } as const;
        waitUntil(
          realtimeBus(env)
            .then((bus) => bus.publish(grant.channel, event))
            .catch((err) => console.error("realtime publish", err)),
        );
        return new Response(null, { status: 204 });
      },
    },
  },
});
