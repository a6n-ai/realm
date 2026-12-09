import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

type Handler = (ctx: { request: Request; params: Record<string, string> }) => unknown;
type RouteModule = { Route: { options: unknown } };

// [folder under app, the TanStack route, the params TanStack matched, the params the Next handler reads]
const ROUTES: [string, () => Promise<RouteModule>, Record<string, string>?, object?][] = [
  ["api/auth/[...all]", () => import("../routes/api/auth/$")],
  ["api/discounts", () => import("../routes/api/discounts/index")],
  ["api/discounts/[id]", () => import("../routes/api/discounts/$id"), { id: "d_1" }, { id: "d_1" }],
  ["api/discounts/query", () => import("../routes/api/discounts/query")],
  ["api/files/[...key]", () => import("../routes/api/files/$"), { _splat: "classes/a/photo.png" }, { key: ["classes", "a", "photo.png"] }],
  ["api/files/upload", () => import("../routes/api/files/upload")],
  ["api/health", () => import("../routes/api/health")],
  ["api/notifications", () => import("../routes/api/notifications")],
  ["api/realtime", () => import("../routes/api/realtime/index")],
  ["api/realtime/token", () => import("../routes/api/realtime/token")],
  ["join", () => import("../routes/join")],
];

const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];
const exportedMethods = (source: string) =>
  METHODS.filter((m) => new RegExp(`export\\s+(?:(?:async\\s+)?function\\s+${m}\\b|const\\s+(?:${m}\\b|\\{[^}]*\\b${m}\\b[^}]*\\}))`).test(source));

describe("API routes on the TanStack Worker", () => {
  it.each(ROUTES)("%s hands each method of the Next route its request", async (folder, load, matched = {}, read) => {
    const methods = exportedMethods(readFileSync(`app/${folder}/route.ts`, "utf8"));
    expect(methods.length).toBeGreaterThan(0);
    const next = Object.fromEntries(methods.map((m) => [m, vi.fn((..._args: unknown[]) => new Response(m))]));
    vi.doMock(`@/app/${folder}/route`, () => next);

    const handlers = ((await load()).Route.options as { server: { handlers: Record<string, Handler> } }).server.handlers;
    expect(Object.keys(handlers).sort()).toEqual(["ANY", ...methods].sort());

    const preflight = (await handlers.ANY!({ request: new Request("http://localhost/api/x", { method: "OPTIONS" }), params: matched })) as Response;
    const allowed = [...new Set([...methods, "OPTIONS", ...(methods.includes("GET") ? ["HEAD"] : [])])].sort();
    expect(preflight.headers.get("allow")).toBe(allowed.join(", "));

    for (const method of methods) {
      const request = new Request("http://localhost/api/x", { method });
      await handlers[method]!({ request, params: matched });
      const [first, second] = next[method]!.mock.calls[0]!;
      // Typecheck refuses a route that drops a request a handler needs.
      if (first !== undefined) expect(first).toBe(request);
      if (read) await expect((second as { params: Promise<object> }).params).resolves.toEqual(read);
    }
  });

  it("covers every app route.ts", () => {
    const found = (readdirSync("app", { recursive: true }) as string[])
      .filter((f) => /(^|\/)route\.ts$/.test(f))
      .map((f) => f.replace(/\/?route\.ts$/, ""));
    expect(found.sort()).toEqual(ROUTES.map(([folder]) => folder).sort());
  });
});

it("every API route answers the methods its handler leaves out", () => {
  const files = (readdirSync("src/routes/api", { recursive: true }) as string[]).filter((f) => f.endsWith(".ts"));
  expect(files.length).toBeGreaterThan(8);
  expect(files.filter((f) => !readFileSync(`src/routes/api/${f}`, "utf8").includes("ANY: otherMethods("))).toEqual([]);
});

describe("metadata routes", () => {
  it("serves robots.txt and sitemap.xml on GET only", async () => {
    const robots = ((await import("../routes/robots[.]txt")).Route.options as { server: { handlers: Record<string, Handler> } }).server.handlers;
    const sitemap = ((await import("../routes/sitemap[.]xml")).Route.options as { server: { handlers: Record<string, Handler> } }).server.handlers;
    const get = (path: string) => new Request(`http://localhost${path}`);
    const robotsRes = (await robots.GET!({ request: get("/robots.txt"), params: {} })) as Response;
    expect(robotsRes.headers.get("content-type")).toContain("text/plain");
    expect(await robotsRes.text()).toContain("Sitemap: ");
    const sitemapRes = (await sitemap.GET!({ request: get("/sitemap.xml"), params: {} })) as Response;
    expect(sitemapRes.headers.get("content-type")).toContain("application/xml");
    expect(await sitemapRes.text()).toContain("<urlset");
    for (const handlers of [robots, sitemap]) {
      expect(((await handlers.ANY!({ request: new Request("http://localhost/x", { method: "POST" }), params: {} })) as Response).status).toBe(405);
    }
  });
});
