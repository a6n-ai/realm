import { describe, expect, it, vi } from "vitest";
import { csrfMiddleware, startInstance } from "../start";

type Ctx = { request: Request; next: () => unknown; handlerType: "serverFn" | "router" };
type Middleware = { options: { server: (c: Ctx) => unknown } };
const run = (ctx: Ctx) => (csrfMiddleware as unknown as Middleware).options.server(ctx);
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
