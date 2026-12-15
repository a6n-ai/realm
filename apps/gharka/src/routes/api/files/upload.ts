import { AppError } from "@foundry/commons/errors";
import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { requireActor } from "../../../lib/auth/actor";
import { isPrefix, PREFIXES, storeImage } from "../../../lib/files/store";

const refuse = (status: number, message: string) => Response.json({ error: message }, { status });

// Staff upload one image; the form says where it goes (its prefix), and that prefix's permission decides who may.
export const Route = createFileRoute("/api/files/upload")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const form = await request.formData().catch(() => null);
        const file = form?.get("file");
        const prefix = form?.get("prefix");
        if (!(file instanceof File) || !isPrefix(prefix)) return refuse(400, "No file provided");
        const isPublic = form?.get("visibility") !== "private";
        try {
          await requireActor(env, request.headers, { permission: PREFIXES[prefix], write: true });
        } catch (err) {
          if (err instanceof AppError) return refuse(err.status, err.message);
          throw err;
        }
        const stored = await storeImage(env.FILES, file, prefix, isPublic);
        return "error" in stored ? refuse(400, stored.error) : Response.json({ url: stored.url });
      },
      ANY: () => new Response(null, { status: 405, headers: { allow: "POST" } }),
    },
  },
});
