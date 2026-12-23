import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Reads the local storage dir through the real TanStack route (the Worker preview has no host disk).
const dir = mkdtempSync(path.join(tmpdir(), "xp-files-"));
process.env.FILES_LOCAL_DIR = dir;
mkdirSync(path.join(dir, "public/classes/a"), { recursive: true });
writeFileSync(path.join(dir, "public/classes/a/known.txt"), "hello");

const { Route } = await import("../../../../src/routes/api/files/$");
const handlers = (Route.options as unknown as { server: { handlers: Record<string, (ctx: { request: Request; params: Record<string, string> }) => Promise<Response>> } }).server.handlers;
const get = (key: string) => handlers.GET!({ request: new Request(`http://localhost/api/files/${key}`), params: { _splat: key } });

describe("GET /api/files/*", () => {
  it("serves a stored file with a long cache", async () => {
    const res = await get("public/classes/a/known.txt");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("hello");
    expect(res.headers.get("cache-control")).toContain("immutable");
  });

  it("answers 404 for an unknown key", async () => {
    expect((await get("public/classes/a/none.txt")).status).toBe(404);
  });
});
