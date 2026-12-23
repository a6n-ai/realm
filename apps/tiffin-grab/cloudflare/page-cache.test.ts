import { describe, expect, it, vi } from "vitest";
import { cachedPage, edgeTtl, isCacheablePage } from "./page-cache.js";

const req = (url: string, headers: Record<string, string> = {}, method = "GET") => new Request(url, { method, headers });

function fakeCache() {
  const store = new Map<string, Response>();
  return {
    store,
    match: async (k: Request) => store.get(k.url)?.clone(),
    put: async (k: Request, r: Response) => void store.set(k.url, r),
  };
}
const ctx = () => {
  const pending: Promise<unknown>[] = [];
  return { pending, waitUntil: (p: Promise<unknown>) => pending.push(p) };
};
const page = (headers: Record<string, string> = {}) =>
  new Response("<html>", { status: 200, headers: { "cache-control": "public, max-age=0, must-revalidate, s-maxage=60", ...headers } });

describe("map files", () => {
  it("are cached on every host, signed in or not", () => {
    for (const url of ["https://tiffingrab.ca/api/map/tiles/10/286/373", "https://app.tiffingrab.ca/api/map/style", "https://health.tiffingrab.ca/api/map/sprites/sprites.png"]) {
      expect(isCacheablePage(req(url, { cookie: "franchise=x" }))).toBe(true);
    }
  });

  it("are not cached with a query, which would give anyone unlimited cache keys", () => {
    expect(isCacheablePage(req("https://app.tiffingrab.ca/api/map/tiles/10/286/373?x=1"))).toBe(false);
  });

  it("keep tiles a day and the style five minutes, as their own headers promise", () => {
    expect(edgeTtl(req("https://app.tiffingrab.ca/api/map/tiles/10/286/373"), {})).toBe(86400);
    expect(edgeTtl(req("https://app.tiffingrab.ca/api/map/glyphs/Noto%20Sans%20Regular/0-255.pbf"), {})).toBe(86400);
    expect(edgeTtl(req("https://app.tiffingrab.ca/api/map/style"), { CF_CACHE_PURGE_TOKEN: "t" })).toBe(300);
  });
});

describe("isCacheablePage", () => {
  it("caches the public API and discovery docs, query included, cookies or not", () => {
    expect(isCacheablePage(req("https://tiffingrab.ca/api/public/v1/delivery/check?postal=M5V"))).toBe(true);
    expect(isCacheablePage(req("https://tiffingrab.ca/.well-known/ai-catalog.json", { cookie: "franchise=x" }))).toBe(true);
    expect(isCacheablePage(req("https://tiffingrab.ca/api/public/mcp", {}, "POST"))).toBe(false);
    expect(isCacheablePage(req("https://tiffingrab.ca/api/plans"))).toBe(false);
    expect(isCacheablePage(req("https://app.tiffingrab.ca/api/public/v1/plans"))).toBe(false);
  });

  it("caches the agent documents llms.txt and pricing.md on the apex only", () => {
    expect(isCacheablePage(req("https://tiffingrab.ca/llms.txt"))).toBe(true);
    expect(isCacheablePage(req("https://tiffingrab.ca/pricing.md", { cookie: "franchise=x" }))).toBe(true);
    expect(isCacheablePage(req("https://tiffingrab.ca/llms.txt", {}, "POST"))).toBe(false);
    expect(isCacheablePage(req("https://app.tiffingrab.ca/llms.txt"))).toBe(false);
  });

  it("accepts a plain GET of a public apex page", () => {
    expect(isCacheablePage(req("https://tiffingrab.ca/pricing"))).toBe(true);
    expect(isCacheablePage(req("https://tiffingrab.ca/"))).toBe(true);
  });

  it("caches the four health. pages under their own host and nothing else there", () => {
    for (const p of ["/", "/menu", "/pricing", "/faq"]) expect(isCacheablePage(req(`https://health.tiffingrab.ca${p}`))).toBe(true);
    expect(isCacheablePage(req("https://health.tiffingrab.ca/about"))).toBe(false);
    expect(isCacheablePage(req("https://health.tiffingrab.ca/pricing?ref=ABC"))).toBe(false);
  });

  it.each([
    ["other host", req("https://app.tiffingrab.ca/pricing")],
    ["non-public path", req("https://tiffingrab.ca/me")],
    ["query string", req("https://tiffingrab.ca/pricing?ref=ABC")],
    ["router data", req("https://tiffingrab.ca/pricing", { rsc: "1" })],
    ["prefetch", req("https://tiffingrab.ca/pricing", { "next-router-prefetch": "1" })],
    ["franchise cookie", req("https://tiffingrab.ca/pricing", { cookie: "a=1; franchise=north" })],
    ["POST", req("https://tiffingrab.ca/pricing", {}, "POST")],
    ["session without hint", req("https://tiffingrab.ca/pricing", { cookie: "__Secure-tiffingrab.session_token=x" })],
    ["hint without session", req("https://tiffingrab.ca/pricing", { cookie: "tg_signed_in=1" })],
  ])("rejects %s", (_, r) => expect(isCacheablePage(r)).toBe(false));

  it("accepts a signed-in visitor whose hint is in step", () => {
    expect(isCacheablePage(req("https://tiffingrab.ca/pricing", { cookie: "tiffingrab.session_token=x; tg_signed_in=1" }))).toBe(true);
  });
});

describe("cachedPage", () => {
  it("renders once, then serves the stored copy with the origin Cache-Control", async () => {
    const cache = fakeCache();
    const render = vi.fn(async () => page());
    const c = ctx();
    const first = await cachedPage(req("https://tiffingrab.ca/pricing"), c, render, cache);
    await Promise.all(c.pending);
    expect(await first.text()).toBe("<html>");
    expect(cache.store.get("https://tiffingrab.ca/pricing")?.headers.get("cache-control")).toBe("public, max-age=60");

    const second = await cachedPage(req("https://tiffingrab.ca/pricing"), ctx(), render, cache);
    expect(render).toHaveBeenCalledTimes(1);
    expect(await second.text()).toBe("<html>");
    expect(second.headers.get("cache-control")).toBe("public, max-age=0, must-revalidate, s-maxage=60");
    expect(second.headers.has("x-origin-cache-control")).toBe(false);
  });

  it.each([
    ["non-200", new Response("x", { status: 404, headers: { "cache-control": "public" } })],
    ["private", new Response("x", { status: 200, headers: { "cache-control": "private, no-cache" } })],
    ["set-cookie", page({ "set-cookie": "ref=ABC" })],
  ])("never stores a %s response", async (_, res) => {
    const cache = fakeCache();
    const c = ctx();
    await cachedPage(req("https://tiffingrab.ca/pricing"), c, async () => res, cache);
    await Promise.all(c.pending);
    expect(cache.store.size).toBe(0);
  });
});

describe("edge TTL", () => {
  it("keeps pages an hour only when site edits can purge them", async () => {
    const { edgeTtl } = await import("./page-cache.js");
    expect(edgeTtl(req("https://tiffingrab.ca/menu"), {})).toBe(60);
    expect(edgeTtl(req("https://tiffingrab.ca/menu"), { CF_CACHE_PURGE_TOKEN: "t" })).toBe(3600);
    expect(edgeTtl(req("https://tiffingrab.ca/api/public/v1/plans"), { CF_CACHE_PURGE_TOKEN: "t" })).toBe(60);
    expect(edgeTtl(req("https://tiffingrab.ca/llms.txt"), {})).toBe(300);
    expect(edgeTtl(req("https://tiffingrab.ca/pricing.md"), { CF_CACHE_PURGE_TOKEN: "t" })).toBe(300);
  });

  it("never keeps a STALE render for the long TTL", async () => {
    const cache = fakeCache();
    const c = ctx();
    await cachedPage(req("https://tiffingrab.ca/menu"), c, async () => page({ "x-opennext-cache": "STALE" }), cache, 3600);
    await Promise.all(c.pending);
    expect(cache.store.get("https://tiffingrab.ca/menu")?.headers.get("cache-control")).toBe("public, max-age=60");
    const c2 = ctx();
    await cachedPage(req("https://tiffingrab.ca/faq"), c2, async () => page({ "x-opennext-cache": "HIT" }), cache, 3600);
    await Promise.all(c2.pending);
    expect(cache.store.get("https://tiffingrab.ca/faq")?.headers.get("cache-control")).toBe("public, max-age=3600");
  });
});
