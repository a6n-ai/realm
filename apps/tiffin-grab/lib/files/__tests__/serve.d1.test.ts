import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MemoryStorageProvider } from "@foundry/storage";
import { openD1 } from "@/db/d1/spike/harness";
import { mintAccessKeyD1, securedFilesD1, staticFilesD1 } from "../files.d1";
import { serveFileD1 } from "../serve.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

const get = (path: string, ak?: string) => new Request(`https://x.test/api/files/${path}${ak ? `?ak=${ak}` : ""}`);

describe("serving files on D1", () => {
  it("gives a secured file only to a valid unspent access key, and a static file to anyone", async () => {
    const mem = new MemoryStorageProvider();
    await securedFilesD1(h.db, mem).create("tickets/t1/a.png", new Uint8Array([1, 2]), { contentType: "image/png" });
    await staticFilesD1(h.db, mem).create("logo.png", new Uint8Array([7]), { contentType: "image/png" });
    const serve = (path: string, ak?: string) => serveFileD1(h.db, get(path, ak), path.split("/"), mem);

    expect((await serve("tickets/t1/a.png")).status).toBe(403);
    expect((await serve("tickets/t1/a.png", "nope")).status).toBe(403);
    const { accessKey } = await mintAccessKeyD1(h.db, "tickets/t1/a.png", { ttlSeconds: 60, limit: 1 });
    const ok = await serve("tickets/t1/a.png", accessKey);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("Cache-Control")).toBe("private, no-store");
    expect((await serve("tickets/t1/a.png", accessKey)).status).toBe(403);

    const pub = await serve("public/logo.png");
    expect(pub.status).toBe(200);
    expect(pub.headers.get("Cache-Control")).toContain("immutable");
    expect((await serve("public/missing.png")).status).toBe(404);
  });
});
