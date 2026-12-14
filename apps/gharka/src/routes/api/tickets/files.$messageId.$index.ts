import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { getDb } from "../../../db/client";
import { whoIsAsking } from "../../../lib/realtime/access";
import { fileAccess } from "../../../lib/tickets/attachments";

// 404 for every refusal, so the route cannot be used to probe which messages exist.
const notFound = () => new Response("Not found", { status: 404 });
// RFC 5987 also reserves '()*, which encodeURIComponent leaves bare.
const encodeName = (name: string) => encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

export const Route = createFileRoute("/api/tickets/files/$messageId/$index")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const who = /^\d+$/.test(params.index) && (await whoIsAsking(env, request.headers));
        const file = who && (await fileAccess(getDb(env), who, params.messageId, Number(params.index)));
        if (!file) return notFound();
        const thumb = new URL(request.url).searchParams.get("thumb") === "1";
        const obj = await env.FILES.get(thumb ? file.thumbKey : file.key);
        if (!obj) return notFound();
        return new Response(obj.body, {
          headers: {
            // The thumbnail was stored with its own sniffed type; the row's type is the original's.
            "content-type": (thumb && obj.httpMetadata?.contentType) || file.type,
            "x-content-type-options": "nosniff",
            "cache-control": "private, max-age=3600",
            "content-disposition": `inline; filename*=UTF-8''${encodeName(file.name)}`,
          },
        });
      },
    },
  },
});
