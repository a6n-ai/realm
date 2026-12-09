import { describe, expect, it, vi } from "vitest";
import { cookieOriginMiddleware, csrfMiddleware, startInstance } from "../start";

type Ctx = { request: Request; next: () => unknown; handlerType: "serverFn" | "router" };
type Middleware = { options: { server: (c: Ctx) => unknown } };
const run = (ctx: Ctx, middleware: unknown = csrfMiddleware) => (middleware as Middleware).options.server(ctx);
const serverFn = (headers: Record<string, string>) => new Request("https://xplorers.a6n.ai/_serverFn/abc", { method: "POST", headers });

describe("CSRF middleware on the start instance", () => {
  it("refuses a cross-origin server function request", async () => {
    const next = vi.fn();
    const res = (await run({ request: serverFn({ origin: "https://evil.example", "sec-fetch-site": "cross-site" }), next, handlerType: "serverFn" })) as Response;
    expect(res.status).toBe(403);
    expect(next).not.toHaveBeenCalled();
  });
  it("lets a same-origin server function request through", async () => {
    const next = vi.fn(() => "passed");
    expect(await run({ request: serverFn({ origin: "https://xplorers.a6n.ai", "sec-fetch-site": "same-origin" }), next, handlerType: "serverFn" })).toBe("passed");
  });
  it("does not check ordinary page requests", async () => {
    const next = vi.fn(() => "page");
    expect(await run({ request: new Request("https://xplorers.a6n.ai/dashboard", { headers: { "sec-fetch-site": "cross-site" } }), next, handlerType: "router" })).toBe("page");
  });
  it("is registered as a request middleware, with the error mask as a function middleware", () => {
    const options = startInstance.getOptions() as { requestMiddleware?: unknown[]; functionMiddleware?: unknown[] };
    expect(options.requestMiddleware).toContain(csrfMiddleware);
    expect(options.functionMiddleware).toHaveLength(1);
  });
});

describe("origin check on requests that carry the session cookie", () => {
  const SESSION = "a=1; better-auth.session_token=abc";
  // A sibling a6n.ai host is same-site, so the Lax cookie rides along with its POST.
  const sibling = { origin: "https://evil.a6n.ai", "sec-fetch-site": "same-site" };
  const send = async (path: string, headers: Record<string, string>, { method = "POST", cookie = SESSION }: { method?: string; cookie?: string } = {}) => {
    const request = new Request(`https://xplorers.a6n.ai${path}`, { method, headers: cookie ? { ...headers, cookie } : headers });
    const res = await run({ request, next: () => "passed", handlerType: "router" }, cookieOriginMiddleware);
    return res instanceof Response ? res.status : res;
  };

  it.each(["POST", "PUT", "PATCH", "DELETE"])("refuses a %s from a sibling subdomain", async (method) => {
    expect(await send("/api/discounts/dsc_1", sibling, { method })).toBe(403);
  });
  it("refuses it under the __Secure- cookie name, an encoded or upper-case path, and with only an Origin", async () => {
    expect(await send("/api/files/upload", sibling, { cookie: "__Secure-better-auth.session_token=abc" })).toBe(403);
    expect(await send("/%61pi/files/upload", sibling)).toBe(403);
    expect(await send("/API/files/upload", sibling)).toBe(403);
    expect(await send("/api/files/upload", { origin: "https://evil.example" })).toBe(403);
  });
  it.each([
    ["the app itself", { origin: "https://xplorers.a6n.ai", "sec-fetch-site": "same-origin" }],
    ["a typed or bookmarked request", { "sec-fetch-site": "none" }],
    ["a client that sends no origin headers", {}],
  ] as [string, Record<string, string>][])("lets %s through", async (_who, headers) => {
    expect(await send("/api/files/upload", headers)).toBe("passed");
  });
  it("lets reads, cookie-less requests and Better Auth's own routes through", async () => {
    for (const method of ["GET", "HEAD", "OPTIONS"]) expect(await send("/api/files/upload", sibling, { method })).toBe("passed");
    expect(await send("/api/files/upload", sibling, { cookie: "" })).toBe("passed");
    expect(await send("/api/auth/sign-out", sibling)).toBe("passed");
  });
  it("leaves server functions to the stricter check", async () => {
    const request = new Request("https://xplorers.a6n.ai/_serverFn/abc", { method: "POST", headers: { ...sibling, cookie: SESSION } });
    expect(await run({ request, next: () => "passed", handlerType: "serverFn" }, cookieOriginMiddleware)).toBe("passed");
  });
  it("is registered", () => {
    expect((startInstance.getOptions() as { requestMiddleware?: unknown[] }).requestMiddleware).toContain(cookieOriginMiddleware);
  });
});
