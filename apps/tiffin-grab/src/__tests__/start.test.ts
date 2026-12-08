import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { csrfMiddleware, startInstance, cookieOriginMiddleware } from "../start";

type Ctx = { request: Request; next: () => unknown; handlerType: "serverFn" | "router" };
type Middleware = { options: { server: (c: Ctx) => unknown } };
const run = (ctx: Ctx, middleware: unknown = csrfMiddleware) => (middleware as Middleware).options.server(ctx);
const serverFn = (headers: Record<string, string>) => new Request("https://app.tiffingrab.ca/_serverFn/abc", { method: "POST", headers });

describe("CSRF middleware on the start instance", () => {
  it("refuses a cross-origin server function request", async () => {
    const next = vi.fn();
    const res = (await run({ request: serverFn({ origin: "https://evil.example", "sec-fetch-site": "cross-site" }), next, handlerType: "serverFn" })) as Response;
    expect(res.status).toBe(403);
    expect(next).not.toHaveBeenCalled();
  });
  it("lets a same-origin server function request through", async () => {
    const next = vi.fn(() => "passed");
    const res = await run({ request: serverFn({ origin: "https://app.tiffingrab.ca", "sec-fetch-site": "same-origin" }), next, handlerType: "serverFn" });
    expect(res).toBe("passed");
  });
  it("does not check ordinary page requests", async () => {
    const next = vi.fn(() => "page");
    const res = await run({ request: new Request("https://app.tiffingrab.ca/dashboard", { headers: { "sec-fetch-site": "cross-site" } }), next, handlerType: "router" });
    expect(res).toBe("page");
  });
  it("is registered as a request middleware", () => {
    const options = startInstance.getOptions() as { requestMiddleware?: unknown[] };
    expect(options.requestMiddleware).toContain(csrfMiddleware);
  });
});

describe("origin check on requests that carry the session cookie", () => {
  const SESSION = "__Secure-tiffingrab.session_token=abc";
  const sibling = { origin: "https://evil.tiffingrab.ca", "sec-fetch-site": "same-site" };
  const send = async (path: string, headers: Record<string, string>, { method = "POST", cookie = SESSION }: { method?: string; cookie?: string } = {}) => {
    const request = new Request(`https://app.tiffingrab.ca${path}`, { method, headers: cookie ? { ...headers, cookie } : headers });
    const res = await run({ request, next: () => "passed", handlerType: "router" }, cookieOriginMiddleware);
    return res instanceof Response ? res.status : res;
  };

  beforeEach(() => {
    vi.stubEnv("AUTH_COOKIE_DOMAIN", "tiffingrab.ca");
    vi.stubEnv("CORS_ORIGINS", "https://partner.example");
  });
  afterEach(() => vi.unstubAllEnvs());

  it.each(["POST", "PUT", "PATCH", "DELETE"])("refuses a %s from a sibling subdomain", async (method) => {
    expect(await send("/api/files/upload", sibling, { method })).toBe(403);
  });
  it("refuses it under the unprefixed cookie name, an encoded or upper-case path, and with no Sec-Fetch-Site", async () => {
    expect(await send("/api/files/upload", sibling, { cookie: "a=1; tiffingrab.session_token=abc" })).toBe(403);
    expect(await send("/%61pi/files/upload", sibling)).toBe(403);
    expect(await send("/API/files/upload", sibling)).toBe(403);
    expect(await send("/api/files/upload", { origin: "https://evil.example" })).toBe(403);
  });
  it.each([
    ["the app itself", { origin: "https://app.tiffingrab.ca", "sec-fetch-site": "same-origin" }],
    ["the apex", { origin: "https://tiffingrab.ca", "sec-fetch-site": "same-site" }],
    ["the health site", { origin: "https://health.tiffingrab.ca", "sec-fetch-site": "same-site" }],
    ["a CORS_ORIGINS entry", { origin: "https://partner.example", "sec-fetch-site": "cross-site" }],
    ["a typed or bookmarked request", { "sec-fetch-site": "none" }],
    ["a client that sends no origin headers", {}],
  ] as [string, Record<string, string>][])("lets %s through", async (_who, headers) => {
    expect(await send("/api/files/upload", headers)).toBe("passed");
  });
  it("lets reads through", async () => {
    for (const method of ["GET", "HEAD", "OPTIONS"]) expect(await send("/api/files/upload", sibling, { method })).toBe("passed");
  });
  it("lets a request without the session cookie through: webhooks, cron, Relay, MCP, mail providers", async () => {
    expect(await send("/api/files/upload", sibling, { cookie: "" })).toBe("passed");
    expect(await send("/api/files/upload", sibling, { cookie: "tg_signed_in=1" })).toBe("passed");
  });
  it("refuses a sibling that sends no Origin", async () => {
    vi.stubEnv("CORS_ORIGINS", "");
    expect(await send("/api/files/upload", { "sec-fetch-site": "same-site" })).toBe(403);
  });
  it.each(["/api/auth/sign-out", "/api/public/mcp"])(
    "leaves %s to its own check",
    async (path) => {
      expect(await send(path, sibling)).toBe("passed");
    },
  );
  it("leaves server functions to the stricter check", async () => {
    const request = new Request("https://app.tiffingrab.ca/_serverFn/abc", { method: "POST", headers: { ...sibling, cookie: SESSION } });
    expect(await run({ request, next: () => "passed", handlerType: "serverFn" }, cookieOriginMiddleware)).toBe("passed");
  });
  it("is registered", () => {
    expect((startInstance.getOptions() as { requestMiddleware?: unknown[] }).requestMiddleware).toContain(cookieOriginMiddleware);
  });
});
