import { describe, expect, it, vi } from "vitest";
import { isCacheable, throughEdgeCache } from "../edge-cache";

const PAGE = "/plans";
const get = (path: string, headers: Record<string, string> = {}) => new Request(`https://example.test${path}`, { headers });
const html = (init: ResponseInit = {}) => new Response("<p>hi</p>", { ...init, headers: { "content-type": "text/html", ...(init.headers as Record<string, string>) } });

function setup() {
  const store = new Map<string, Response>();
  const cache = { match: async (r: Request) => store.get(r.url)?.clone(), put: async (r: Request, res: Response) => void store.set(r.url, res) };
  const pending: Promise<unknown>[] = [];
  return { cache, ctx: { waitUntil: (p: Promise<unknown>) => void pending.push(p) }, settle: () => Promise.all(pending), store };
}

describe("isCacheable", () => {
  it("takes an anonymous GET of a listed page", () => {
    expect(isCacheable(get(PAGE))).toBe(true);
    expect(isCacheable(get(PAGE, { cookie: "_ga=1; theme=dark" }))).toBe(true);
  });
  it.each([
    ["a POST", new Request(`https://example.test${PAGE}`, { method: "POST" })],
    ["a query string", get(`${PAGE}?x=1`)],
    ["a page that is not listed", get("/dashboard")],
    ["a session cookie", get(PAGE, { cookie: "x.session_token=abc" })],
    ["a prefixed session cookie", get(PAGE, { cookie: "__Secure-better-auth.session_token=abc" })],
  ])("refuses %s", (_name, request) => expect(isCacheable(request)).toBe(false));
});

describe("throughEdgeCache", () => {
  it("renders once, then serves the stored copy", async () => {
    const { cache, ctx, settle } = setup();
    const render = vi.fn(async () => html());
    const first = await throughEdgeCache(get(PAGE), ctx, render, cache);
    await settle();
    const second = await throughEdgeCache(get(PAGE), ctx, render, cache);
    expect(render).toHaveBeenCalledTimes(1);
    expect(await second.text()).toBe(await first.text());
    expect(second.headers.get("cache-control")).toContain("s-maxage=60");
  });

  it("renders without the visitor's cookies", async () => {
    const { cache, ctx } = setup();
    const render = vi.fn(async (r: Request) => html({ headers: { "x-cookie": r.headers.get("cookie") ?? "none" } }));
    const out = await throughEdgeCache(get(PAGE, { cookie: "_ga=1" }), ctx, render, cache);
    expect(out.headers.get("x-cookie")).toBe("none");
  });

  it.each([
    ["sets a cookie", () => html({ headers: { "set-cookie": "a=b" } })],
    ["is not a 200", () => html({ status: 404 })],
    ["has its own cache-control", () => html({ headers: { "cache-control": "no-store" } })],
    ["is not text", () => new Response("{}", { headers: { "content-type": "application/json" } })],
  ])("never stores an answer that %s", async (_name, answer) => {
    const { cache, ctx, settle, store } = setup();
    await throughEdgeCache(get(PAGE), ctx, async () => answer(), cache);
    await settle();
    expect(store.size).toBe(0);
  });

  it("goes straight to the render for a visitor with a session", async () => {
    const { cache, ctx, store } = setup();
    const render = vi.fn(async () => html());
    await throughEdgeCache(get(PAGE, { cookie: "x.session_token=abc" }), ctx, render, cache);
    expect(render).toHaveBeenCalledTimes(1);
    expect(store.size).toBe(0);
  });

  it("renders when the runtime has no cache", async () => {
    const render = vi.fn(async () => html());
    await throughEdgeCache(get(PAGE), { waitUntil: () => {} }, render, undefined);
    expect(render).toHaveBeenCalledTimes(1);
  });
});
