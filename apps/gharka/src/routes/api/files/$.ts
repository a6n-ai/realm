import { AppError } from "@foundry/commons/errors";
import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { requireActor } from "../../../lib/auth/actor";
import { KEY, PUBLIC_KEY_PREFIX } from "../../../lib/files/store";

// Public objects are open and cached for good (a new upload is a new key). Private ones need a staff session.
export const Route = createFileRoute("/api/files/$")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const key = params._splat ?? "";
        if (!KEY.test(key)) return new Response("Not found", { status: 404 });
        const isPublic = key.startsWith(PUBLIC_KEY_PREFIX);
        if (!isPublic) {
          try {
            await requireActor(env, request.headers);
          } catch (err) {
            if (err instanceof AppError) return new Response(err.message, { status: err.status });
            throw err;
          }
        }
        const object = await env.FILES.get(key);
        if (!object) return new Response("Not found", { status: 404 });
        return new Response(object.body, {
          headers: {
            "content-type": object.httpMetadata?.contentType ?? "application/octet-stream",
            "x-content-type-options": "nosniff",
            "cache-control": isPublic ? "public, max-age=31536000, immutable" : "private, no-store",
          },
        });
      },
      ANY: () => new Response(null, { status: 405, headers: { allow: "GET" } }),
    },
  },
});
