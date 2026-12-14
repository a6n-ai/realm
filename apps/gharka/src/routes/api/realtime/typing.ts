import { createFileRoute } from "@tanstack/react-router";
import { env, waitUntil } from "cloudflare:workers";
import { checkCustomerOrigin } from "../../../lib/auth/actor";
import { authorizeChannel } from "../../../lib/realtime/access";
import { realtimeBus } from "../../../lib/realtime/bus";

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
        const body = (await request.json().catch(() => null)) as { channel?: unknown; typing?: unknown } | null;
        if (!body || typeof body.channel !== "string" || !body.channel) return new Response("Missing channel", { status: 400 });
        const grant = await authorizeChannel(env, request.headers, body.channel);
        if (!grant) return new Response("Forbidden", { status: 403 });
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
