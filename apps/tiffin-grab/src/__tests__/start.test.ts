import { describe, expect, it, vi } from "vitest";
import { csrfMiddleware, startInstance } from "../start";

type Ctx = { request: Request; next: () => unknown; handlerType: "serverFn" | "router" };
const run = (ctx: Ctx) => (csrfMiddleware as unknown as { options: { server: (c: Ctx) => unknown } }).options.server(ctx);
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
