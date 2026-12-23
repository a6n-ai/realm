import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { depsFor } from "../lib/deps";
import { resolveEstimateLink } from "../lib/estimate/link";

// Reads only: WhatsApp opens the link to draw its preview.
export const Route = createFileRoute("/q/$code")({
  server: {
    handlers: {
      GET: async ({ params }) => new Response(null, { status: 302, headers: { location: (await resolveEstimateLink(depsFor(env).db, params.code)) ?? "/plan" } }),
    },
  },
});
