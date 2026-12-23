import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";

// Reads D1 so a broken binding shows up here and not in a customer's form.
export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: async () => {
        await env.DB.prepare("select 1").first();
        return Response.json({ ok: true });
      },
    },
  },
});
