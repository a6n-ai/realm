// GET /api/files/<key>: serves one stored object. A path with a secured row needs a valid, unspent access key (?ak=); anything else is a
// public static file. D1 twin of app/api/files/[...key]/route.ts, taking the db and storage so the route only binds them.
import type { StorageProvider } from "@foundry/storage";
import type { Db } from "@/db/d1/client";
import { isSecuredD1, makeStorage, validateAccessKeyD1 } from "./files.d1";

export async function serveFileD1(db: Db, request: Request, key: string[], storage: StorageProvider = makeStorage()): Promise<Response> {
  const path = key.join("/");
  const secured = await isSecuredD1(db, path);
  if (secured) {
    const ak = new URL(request.url).searchParams.get("ak");
    const result = ak ? await validateAccessKeyD1(db, ak, path) : ({ ok: false } as const);
    if (!result.ok) return new Response("Forbidden", { status: 403 });
  }
  try {
    const obj = await storage.get(path);
    return new Response(obj.body as BodyInit, {
      status: 200,
      headers: {
        "Content-Type": obj.contentType ?? "application/octet-stream",
        "Cache-Control": secured ? "private, no-store" : "public, max-age=31536000, immutable",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
